import { expect, test } from 'vitest'
import { acclimatisation, afterStandby, buildDuties, dutyLimits, maxFdpAcclimatised, maxFdpUnknown } from '../src/limits'
import { emptyFlight, type Flight } from '../src/model'

const airports = {
  zones: ['Europe/Berlin', 'America/Toronto'], iata: {},
  positions: { EDDF: [50, 8.6, 0], EDDM: [48.4, 11.8, 0], CYYZ: [43.7, -79.6, 1] } as Record<string, [number, number, number]>,
}
const options = { homeBase: 'EDDF', postFlight: 30, airports, now: Date.parse('2026-03-01') }
const flight = (date: string, dep: string, off: string, arr: string, on: string, extra: Partial<Flight> = {}): Flight =>
  ({ ...emptyFlight(), date, dep, off, arr, on, total: 1, ...extra })

test('Tabelle 2 und 3 der höchsten FDP', () => {
  const at = (h: number, m: number, sectors = 1) => maxFdpAcclimatised(h * 60 + m, sectors)
  expect([at(4, 59), at(5, 0), at(5, 15), at(5, 59), at(6, 0), at(13, 29)]).toEqual([660, 720, 735, 765, 780, 780])
  expect([at(13, 30), at(14, 0), at(15, 0), at(16, 59), at(17, 0)]).toEqual([765, 750, 720, 675, 660])
  expect([at(6, 0, 2), at(6, 0, 3), at(6, 0, 10), at(17, 0, 6)]).toEqual([780, 750, 540, 540])
  expect([maxFdpUnknown(2), maxFdpUnknown(3), maxFdpUnknown(8)]).toEqual([660, 630, 540])
})

test('Tabelle 1 der Akklimatisierung', () => {
  const row = (hours: number) => [47, 48, 72, 96, 120].map(h => acclimatisation(hours * 60, h)).join('')
  expect([row(3), row(6), row(9), row(12)]).toEqual(['BDDDD', 'BXDDD', 'BXXDD', 'BXXXD'])
})

test('Langstrecke mit Rückflug nach zwei Tagen', () => {
  const [out, back] = buildDuties([
    flight('2026-02-03', 'EDDF', '10:00', 'CYYZ', '18:45', { report: '08:15' }),
    flight('2026-02-05', 'CYYZ', '20:45', 'EDDF', '04:30', { report: '19:15' }),
  ], options)
  expect([out.fdp, out.maxFdp, (out.end - out.start) / 60_000]).toEqual([630, 780, 660])
  expect([back.fdp, back.maxFdp]).toEqual([555, 660]) // 59 h, 6 h Unterschied: unbekannt
  expect([out.actualRest, out.requiredRest, back.actualRest]).toEqual([2880, 660, undefined])
})

test('Mehrere Strecken sind ein Dienst, Ruhe zu Hause mindestens 12 h', () => {
  const duties = buildDuties([
    flight('2026-02-03', 'EDDF', '07:00', 'EDDM', '08:00', { report: '06:00' }),
    flight('2026-02-03', 'EDDM', '09:00', 'EDDF', '10:00'),
    flight('2026-02-03', 'EDDF', '21:30', 'EDDM', '22:30', { report: '20:30' }),
  ], options)
  expect(duties.map(d => d.flights.length)).toEqual([2, 1])
  expect(duties[0].fdp).toBe(240)
  expect([duties[0].actualRest, duties[0].requiredRest]).toEqual([600, 720])
})

test('Dienstzeit: Rufbereitschaft zu 25 %, fehlender Check-in wird gemeldet', () => {
  const duties = buildDuties([
    { ...flight('2026-02-01', '', '08:00', '', '16:00'), kind: 'duty', dutyType: 'standby' },
    { ...flight('2026-02-02', '', '08:00', '', '16:00'), kind: 'duty', dutyType: 'ground' },
    flight('2026-02-03', 'EDDF', '23:00', 'EDDM', '00:00'),
  ], options)
  expect(duties[2].reportMissing).toBe(true)
  const [week] = dutyLimits(duties, '2026-02-03')
  expect(week.done).toBe(120 + 480 + 60)
  expect([week.peak, week.peakDate]).toEqual([690, '2026-02-04'])
})

const duty = (date: string, off: string, on: string, dutyType: Flight['dutyType']): Flight =>
  ({ ...flight(date, '', off, '', on), kind: 'duty', dutyType })

test('Ruhe vor und nach Standby', () => {
  const duties = buildDuties([
    duty('2026-02-01', '05:00', '13:00', 'standby'),
    flight('2026-02-02', 'EDDF', '08:00', 'EDDM', '09:00', { report: '07:00' }),
    duty('2026-02-02', '19:30', '23:30', 'airport'),
  ], options)
  expect(duties.map(d => [d.kind, d.actualRest, d.requiredRest])).toEqual([
    ['standby', 1080, 720], ['flight', 600, 600], ['airport', undefined, 600],
  ])
})

test('Abruf beendet den Standby und kürzt die FDP', () => {
  const [standby, called] = buildDuties([
    duty('2026-02-01', '05:00', '15:00', 'standby'),
    flight('2026-02-01', 'EDDF', '14:00', 'EDDM', '15:00', { report: '13:00' }),
  ], options)
  expect((standby.end - standby.start) / 60_000).toBe(480)
  expect(standby.actualRest).toBeUndefined()
  expect(called.maxFdp).toBe(750 - 120) // 14:00 Ortszeit, 8 h Standby
  const airport = (hours: number) => afterStandby(780, { kind: 'airport', start: 0, end: hours * 3_600_000 })
  expect([airport(3), airport(4), airport(6)]).toEqual([780, 720, 600])
})

test('Bodendienste mit kurzer Pause sind ein Dienst', () => {
  const duties = buildDuties([
    duty('2026-02-01', '08:00', '11:00', 'ground'), duty('2026-02-01', '12:00', '16:00', 'ground'),
    duty('2026-04-01', '12:00', '16:00', 'ground'),
  ], options)
  expect(duties.map(d => [(d.end - d.start) / 60_000, d.planned])).toEqual([[480, false], [240, true]])
})
