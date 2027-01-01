import { expect, test } from 'vitest'
import { acclimatisation, afterLocalNights, afterStandby, buildDuties, consecutiveNights, disruptiveKind, dutyLimits, maxFdpAcclimatised, maxFdpInFlightRest, maxFdpUnknown, nightsAtHome, recoveryRest } from '../src/limits'
import { emptyFlight, facilitiesOf, noDefaults, type Flight } from '../src/model'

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
  expect([out.actualRest, out.requiredRest, back.actualRest]).toEqual([2880, 840, undefined])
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

test('Verstärkte Crew: Klasse, Strecken und lange Strecke', () => {
  const at = (pilots: 1 | 2, sectors: number, longest: number) =>
    ([1, 2, 3] as const).map(c => (maxFdpInFlightRest(pilots, c, sectors, longest) ?? 0) / 60)
  expect([at(1, 1, 540), at(2, 1, 540), at(1, 2, 541), at(2, 3, 600), at(2, 4, 600)])
    .toEqual([[16, 15, 14], [17, 16, 15], [17, 16, 15], [17, 16, 15], [0, 0, 0]])
  const long = flight('2026-02-03', 'EDDF', '10:00', 'CYYZ', '18:45', { report: '08:15', crew: 'CP A B\nFO C D\nFO E F' })
  const [detected] = buildDuties([long], options)
  expect([detected.extraPilots, detected.maxFdp, detected.discretionMax, detected.requiredRest]).toEqual([1, 780, 960, 840])
  const [chosen] = buildDuties([{ ...long, ftl: { extraPilots: 1, facility: 1 } }], options)
  expect([chosen.maxFdp, chosen.discretionMax, chosen.inFlightRest]).toEqual([960, 1140, true])
  const [reduced] = buildDuties([{ ...long, ftl: { reducedRest: true } }], options)
  expect([reduced.requiredRest, reduced.discretionMax]).toEqual([600, 900])
})

test('Örtliche Nächte zu Hause nach Zeitunterschied', () => {
  const row = (h: number) => [47, 48, 72, 96].map(e => nightsAtHome(h * 60, e))
  expect([row(3.9), row(4), row(6), row(9), row(12)])
    .toEqual([[0, 0, 0, 0], [2, 2, 3, 3], [2, 2, 3, 3], [2, 3, 3, 4], [2, 3, 4, 5]])
  const nights = (from: string, n: number) => new Date(afterLocalNights(Date.parse(from), n, 'Europe/Berlin')).toISOString()
  // Ankunft 6:00 Ortszeit: Nächte ab 22 Uhr desselben und des nächsten Tages.
  expect(nights('2026-02-03T05:00:00Z', 2)).toBe('2026-02-05T05:00:00.000Z')
  expect(nights('2026-02-03T22:30:00Z', 1)).toBe('2026-02-04T06:30:00.000Z') // 23:30 Uhr reicht noch
  expect(nights('2026-02-03T23:30:00Z', 1)).toBe('2026-02-05T05:00:00.000Z') // 0:30 Uhr nicht mehr
})

test('Rückkehr nach Zeitunterschied und Richtungswechsel', () => {
  const out = flight('2026-02-03', 'EDDF', '10:00', 'CYYZ', '18:45', { report: '08:15' })
  const back = flight('2026-02-05', 'CYYZ', '20:45', 'EDDF', '04:30', { report: '19:15' })
  const [, home] = buildDuties([out, back], options)
  // Dienstende 6:00 Ortszeit am 06.02.: 2 Nächte bis zum 08.02., 6 Uhr Ortszeit.
  expect(new Date(home.end + home.requiredRest * 60_000).toISOString()).toBe('2026-02-08T05:00:00.000Z')
  expect(home.restBasis[0]).toContain('2 local nights')
  const east = { ...airports, zones: [...airports.zones, 'Asia/Tokyo'], positions: { ...airports.positions, RJTT: [35, 139, 2] as [number, number, number] } }
  const [, turned] = buildDuties([out, back,
    flight('2026-02-12', 'EDDF', '10:00', 'RJTT', '22:00', { report: '08:30' }),
    flight('2026-02-14', 'RJTT', '10:00', 'EDDF', '23:00', { report: '08:30' }),
  ], { ...options, airports: east })
  expect(turned.restBasis[0]).toContain('3 local nights')
})

test('Eigene Werte: Check-in-Vorlauf und Weg zur Unterkunft', () => {
  const own = { ...options, reportBefore: 75, travelTime: 50 }
  const [a, b] = buildDuties([flight('2026-02-03', 'EDDF', '10:00', 'EDDM', '11:00'),
    flight('2026-02-04', 'EDDM', '10:00', 'EDDF', '11:00', { report: '09:00' })], own)
  expect([a.fdp, a.requiredRest, a.reportMissing]).toEqual([135, 640, true])
  expect([b.fdp, b.requiredRest]).toEqual([120, 720]) // eingetragener Check-in geht vor
})

test('Verlängerte Ruhe: 36 h, 2 örtliche Nächte, höchstens 168 h dazwischen', () => {
  const day = (date: string, off = '08:00', on = '16:00') =>
    flight(date, 'EDDF', off, 'EDDF', on, { kind: 'duty', dutyType: 'office' as Flight['dutyType'] })
  const rest = (...entries: Flight[]) => recoveryRest(buildDuties(entries, options), options)
  // 40 h frei, 2 Nächte
  expect(rest(day('2026-02-02'), day('2026-02-04')).blocks).toHaveLength(2)
  // 37 h ab 1:30 Uhr Ortszeit: nur eine Nacht
  expect(rest(day('2026-02-02', '20:00', '23:30'), day('2026-02-04', '12:30', '16:00')).blocks).toHaveLength(1)
  // 8 Tage täglich Dienst: 176 h
  const long = rest(...[2, 3, 4, 5, 6, 7, 8, 9].map(d => day(`2026-02-0${d}`))).blocks
  expect([long.length, (long[0].end - long[0].start) / 3_600_000, long[0].until]).toEqual([1, 176, undefined])
  // 2 örtliche Tage: 3. und 4. Februar, danach 6. bis 9. Februar zweimal
  expect(rest(day('2026-02-02'), day('2026-02-05'), day('2026-02-10')).months.get('2026-02')).toBeGreaterThanOrEqual(3)
  expect(recoveryRest(buildDuties([day('2026-02-02'), day('2026-02-05')], options),
    { ...options, now: Date.parse('2026-02-06') }).months.get('2026-02')).toBe(1)
})

test('Nachtdienst, früher Start und spätes Ende', () => {
  const kind = (from: string, to: string, type: 'early' | 'late' = 'early') =>
    disruptiveKind(Date.parse(`2026-02-${from}:00+01:00`), Date.parse(`2026-02-${to}:00+01:00`), 'Europe/Berlin', type)
  expect([kind('03T04:59', '03T12:00'), kind('03T05:00', '03T12:00'), kind('03T06:00', '03T12:00'), kind('03T06:59', '03T12:00', 'late')])
    .toEqual(['Night duty', 'Early start', undefined, 'Early start'])
  expect([kind('03T14:00', '03T22:59'), kind('03T14:00', '03T23:00'), kind('03T14:00', '03T23:59', 'late'),
    kind('03T14:00', '04T01:59', 'late'), kind('03T14:00', '04T02:01'), kind('03T20:00', '04T08:00')])
    .toEqual([undefined, 'Late finish', undefined, 'Late finish', 'Night duty', 'Night duty'])
})

test('60 h verlängerte Ruhe nach 4 Nachtdiensten, frühen Starts oder späten Enden', () => {
  const early = (n: number) => flight(`2026-02-0${n}`, 'EDDF', '05:30', 'EDDM', '06:30', { report: '04:30' }) // 5:30 Uhr Ortszeit
  const minimum = (count: number) => {
    const days = Array.from({ length: count }, (_, i) => early(2 + i))
    const next = flight(`2026-02-0${4 + count}`, 'EDDM', '10:00', 'EDDF', '11:00', { report: '09:00' })
    return recoveryRest(buildDuties([...days, next], options), options).blocks.map(b => [b.disruptive, b.minimum / 60])
  }
  expect(minimum(3)).toEqual([[3, 36], [0, 36]])
  expect(minimum(4)).toEqual([[4, 60], [0, 36]])
})

test('Ruheplatz des Flugzeugtyps verlängert die FDP von selbst', () => {
  const facilityOf = () => 1 as const
  const long = flight('2026-02-03', 'EDDF', '10:00', 'CYYZ', '18:45', { report: '08:15', crew: 'CP A B\nFO C D\nFO E F' })
  const of = (f: Flight, extra = {}) => {
    const [d] = buildDuties([f], { ...options, ...extra })
    return [d.extraPilots, d.facility, d.maxFdp]
  }
  expect(of(long, { facilityOf })).toEqual([1, 1, 960])
  expect(of({ ...long, crew: 'CP A B\nFO C D\nPU E F' }, { facilityOf })).toEqual([0, undefined, 780])
  expect(of({ ...long, ftl: { extraPilots: 1, facility: 3 } }, { facilityOf })).toEqual([1, 3, 840])
  expect(of({ ...long, crew: 'CP A B\nSFO C D\nFO E F' }, { facilityOf })).toEqual([1, 1, 960])
  // Importierte Flüge ohne Position, der eigene Name kann doppelt stehen.
  const imported = { ...long, id: 'pilotlog-1', crew: 'CP A B\nFO C D\nE F\nC D' }
  expect(of(imported, { facilityOf })).toEqual([1, 1, 960])
  expect(of(imported)).toEqual([0, undefined, 780])
  expect(of({ ...imported, crew: 'CP A B\nFO C D\nPU E F\nST G H' }, { facilityOf })).toEqual([0, undefined, 780])
  expect(of({ ...imported, crew: 'CP A B\nFO C D\nE F\nPU G H' }, { facilityOf })).toEqual([1, 1, 960])
  expect(facilitiesOf(noDefaults).A339).toBe(1)
  expect(facilitiesOf({ ...noDefaults, restFacilities: { A339: 0, B789: 2 } })).toEqual({ A339: 0, B789: 2 })
})

test('Aufeinanderfolgende Nachtdienste: nur Ruhe oder Standby dazwischen', () => {
  const night = (day: string) => flight(`2026-02-${day}`, 'EDDF', '01:30', 'EDDF', '04:00', { report: '00:30' }) // ab 1:30 Uhr Ortszeit
  const found = (...entries: Flight[]) => {
    const duties = buildDuties(entries, options)
    const nights = consecutiveNights(duties, recoveryRest(duties, options).blocks)
    return duties.map(d => nights.has(d))
  }
  expect(found(night('03'))).toEqual([false])
  expect(found(night('03'), night('04'), night('05'))).toEqual([true, true, true])
  expect(found(night('03'), duty('2026-02-04', '09:00', '15:00', 'ground'), night('05'))).toEqual([false, false, false])
  expect(found(night('03'), duty('2026-02-03', '18:00', '22:00', 'standby'), night('04'))).toEqual([true, false, true])
  expect(found(night('03'), night('06'))).toEqual([false, false]) // verlängerte Ruhe
})

test('Positionierung: ganz Dienst, FDP nur vor dem eigenen Flug, nie eine Strecke', () => {
  const position = (date: string, dep: string, off: string, arr: string, on: string, extra: Partial<Flight> = {}): Flight =>
    ({ ...duty(date, off, on, 'positioning'), dep, arr, ...extra })
  const fly = flight('2026-02-01', 'EDDF', '10:00', 'KJFK', '18:00')
  const [before, ...none] = buildDuties([position('2026-02-01', 'EDDM', '07:00', 'EDDF', '08:00', { report: '06:00' }), fly], options)
  expect(none).toEqual([])
  expect(before).toMatchObject({ kind: 'flight', fdp: 12 * 60, reportMissing: false })
  expect([before.flights.length, (before.end - before.start) / 60_000]).toEqual([1, 12 * 60 + 30])
  // Ohne Check-in gilt der eingestellte Vorlauf, mit Hinweis.
  expect(buildDuties([position('2026-02-01', 'EDDM', '07:00', 'EDDF', '08:00'), fly], { ...options, reportBefore: 60 })[0]).toMatchObject({ fdp: 12 * 60, reportMissing: true })
  const [after] = buildDuties([{ ...fly, report: '09:00' }, position('2026-02-01', 'KJFK', '20:00', 'EDDF', '23:00')], options)
  expect([after.fdp, (after.end - after.start) / 60_000, after.requiredRest]).toEqual([9 * 60, 14 * 60, 14 * 60])
  // Nach einer Ruhezeit ein eigener Dienst. Er zählt auch für den Ort: auswärts genügen 10 h Ruhe.
  const alone = buildDuties([position('2026-02-01', 'EDDF', '10:00', 'EDDM', '11:00'), flight('2026-02-02', 'EDDM', '10:00', 'EDDF', '11:00', { report: '09:00' })], options)
  expect(alone.map(d => [d.kind, d.requiredRest])).toEqual([['ground', 600], ['flight', 720]])
})
