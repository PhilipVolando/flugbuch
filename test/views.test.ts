import { expect, test } from 'vitest'
import { flightTimeLimits } from '../src/limits'
import { emptyFlight, looksLikeFstd, otherCrew, properName, secondPilot, withSecondPilot, type Flight, isCabin } from '../src/model'
import { toIcao } from '../src/night'
import { colleagues, groupBy } from '../src/stats'

const flight = (date: string, total: number, extra: Partial<Flight> = {}): Flight =>
  ({ ...emptyFlight(), date, off: '08:00', on: '08:00', total, dep: 'XAAA', arr: 'XBBB', ...extra })

test('Namen als Vorname Nachname', () => {
  expect(properName('MUSTER, ERIKA ANNA')).toBe('Erika Anna Muster')
  expect(properName('MÜLLER-ÖZIL, ÉMILE')).toBe('Émile Müller-Özil')
})

test('IATA wird zu ICAO, Unbekanntes bleibt', () => {
  const airports = { zones: [], positions: {}, iata: { AAA: 'XAAA' } }
  expect([toIcao(' aaa', airports), toIcao('XBBB', airports), toIcao('aaa', undefined)]).toEqual(['XAAA', 'XBBB', 'AAA'])
})

test('Simulator an der Kennung erkennen', () => {
  for (const id of ['DE-1A-123', 'FNPT II', 'SIM', 'FFS-2']) expect(looksLikeFstd(id)).toBe(true)
  for (const id of ['D-ESIM', 'D-ABCD', 'OE-1234', 'HB-3021', 'N123AB', 'F-FSAB']) expect(looksLikeFstd(id)).toBe(false)
})

test('Grenzen: 28 Tage gleiten, Jahr und 12 Monate nach Kalender', () => {
  const [days, year, months] = flightTimeLimits([
    flight('2026-03-01', 600), flight('2026-03-02', 300), flight('2025-04-01', 60), flight('2025-03-31', 600),
  ], '2026-03-29')
  expect(days.done).toBe(300)
  expect(year.done).toBe(900)
  expect(months.done).toBe(960)
})

test('Grenzen: Entwürfe nur in der Vorschau, Flug über Mitternacht geteilt', () => {
  const draft = { registration: '', type: '' }
  const [days, year] = flightTimeLimits([
    flight('2026-12-30', 120), flight('2026-12-31', 0, { off: '23:00', on: '03:00', draft }),
  ], '2026-12-30')
  expect([days.done, days.peak, days.peakDate]).toEqual([120, 360, '2027-01-01'])
  expect([year.done, year.peak, year.peakDate]).toEqual([120, 180, '2026-12-31'])
})

test('Crew zählt nur bestätigte Flüge, ohne eigenen Namen', () => {
  const crew = 'CP Erika Muster\nFO Max Beispiel'
  const list = colleagues([
    flight('2026-02-01', 60, { crew }), flight('2026-01-01', 60, { crew: 'CP Erika Muster' }),
    flight('2026-03-01', 60, { crew, draft: { registration: '', type: '' } }),
  ], 'max beispiel')
  expect(list.map(p => [p.name, p.positions, p.flights.length])).toEqual([['Erika Muster', ['CP'], 2]])
})

test('Gruppen summieren je Schlüssel einmal', () => {
  expect(groupBy([flight('2026-01-01', 60, { arr: 'XAAA' })], f => [f.dep, f.arr]))
    .toEqual([{ name: 'XAAA', count: 1, minutes: 60 }])
})

test('Zweiter Pilot: aus der Crew, sonst der eigene Name', () => {
  const own = 'Max Beispiel'
  const f = flight('2026-03-01', 60, { operation: 'MP', picName: 'Erika Muster' })
  expect(secondPilot({ ...f, crew: 'CP Erika Muster\nSFO Tom Probe' }, 'Erika Muster')).toBe('Tom Probe')
  expect(secondPilot(f, own)).toBe(own)
  expect(withSecondPilot(f, own, own)).toBe('CP Erika Muster\nFO Max Beispiel')
  const crew = { ...f, crew: 'CP Erika Muster\nFO Anna Test\nPU Tom Probe' }
  expect(secondPilot(crew, own)).toBe('Anna Test')
  expect(withSecondPilot(crew, 'Max Beispiel ', own)).toBe('CP Erika Muster\nFO Max Beispiel\nPU Tom Probe')
  expect(withSecondPilot(crew, '', own)).toBe('CP Erika Muster\nPU Tom Probe')
  const dual = { ...f, operation: 'SP_SE' as const, crew: 'Erika Muster\nMax Beispiel' }
  expect(withSecondPilot(dual, secondPilot(dual, own), own)).toBe(dual.crew)
  expect(secondPilot({ ...f, picName: own }, own)).toBe('')
})

test('Eigener Name fehlt in der angezeigten Crew', () => {
  const f = flight('2026-03-01', 60, { crew: 'CP Erika Muster\nFO Max Beispiel\nPU Tom Probe' })
  expect(otherCrew(f, 'max beispiel')).toBe('CP Erika Muster\nPU Tom Probe')
  expect(otherCrew(f, '')).toBe(f.crew)
})

test('Kabine und Cockpit nach Kürzel', () => {
  expect(['PU', 'ST', 'FA'].every(isCabin)).toBe(true)
  expect(['', 'PIC', 'CP', 'FO', 'SFO', 'SO', 'RC'].some(isCabin)).toBe(false)
})
