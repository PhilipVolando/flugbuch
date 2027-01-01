import { expect, test } from 'vitest'
import { allowancesOf } from '../src/allowances'
import { toursOf } from '../src/autoExpenses'
import { noSettings, yearTotal, type PaidMeals } from '../src/expenses'
import { emptyFlight, type Flight } from '../src/model'
import type { Airports } from '../src/night'

const zones = ['Europe/Berlin', 'America/Toronto', 'Indian/Mauritius', 'Europe/Athens', 'Europe/Lisbon', 'Europe/London', 'Atlantic/Canary']
const airports: Airports = {
  zones, iata: {},
  positions: Object.fromEntries(['EDDF', 'CYYZ', 'FIMP', 'LGAV', 'LPPT', 'EGLL', 'GCLP'].map((code, i) => [code, [0, 0, i]])),
}
let n = 0
const flight = (date: string, dep: string, off: string, arr: string, on: string): Flight => ({ ...emptyFlight(), id: `f${++n}`, operation: 'MP', date, dep, arr, off, on })
const due = (flights: Flight[], breakfast = false, year = 2026) => allowancesOf(toursOf(flights, 'EDDF', c => c), year, airports, breakfast)

test('Mehrere Tage: der Ort vor Mitternacht Ortszeit zählt, am letzten Tag der letzte Ort im Ausland', () => {
  // Hin am Tag: 1.3. und 2.3. in Kanada, Rückflug abends nach Ortszeit, Ankunft am 3.3.
  const toronto = [flight('2026-03-01', 'EDDF', '10:00', 'CYYZ', '18:30'), flight('2026-03-03', 'CYYZ', '01:00', 'EDDF', '08:30')]
  expect(due(toronto)).toEqual({ due: 3600 + 5400 + 3600, days: 3, missing: 0 })
  expect(due(toronto, true).due).toBe(3600 + 5400 - 1080 + 3600 - 1080)
  // Hin über Nacht: am ersten Tag zählt noch das Inland.
  expect(due([flight('2026-03-01', 'EDDF', '20:00', 'FIMP', '07:00'), flight('2026-03-03', 'FIMP', '05:00', 'EDDF', '17:00')]).due).toBe(1400 + 4400 + 2900)
})

test('Ein Tag zählt erst über 8 Stunden, ohne Zeit an der Home Base, über Nacht einmal', () => {
  expect(due([flight('2026-03-01', 'EDDF', '06:00', 'LGAV', '09:00'), flight('2026-03-01', 'LGAV', '10:00', 'EDDF', '13:00')]).due).toBe(0)
  const long = [flight('2026-03-01', 'EDDF', '06:00', 'LPPT', '09:30'), flight('2026-03-01', 'LPPT', '11:00', 'EDDF', '14:30')]
  expect(due(long).due).toBe(2100)
  expect(due([flight('2026-03-01', 'EDDF', '05:00', 'EGLL', '06:30'), flight('2026-03-01', 'EGLL', '07:30', 'EDDF', '09:00'),
    flight('2026-03-01', 'EDDF', '12:00', 'EGLL', '13:30'), flight('2026-03-01', 'EGLL', '14:30', 'EDDF', '16:00')]).due).toBe(0)
  expect(due([flight('2026-03-01', 'EDDF', '20:00', 'GCLP', '01:00'), flight('2026-03-02', 'GCLP', '02:00', 'EDDF', '06:30')])).toMatchObject({ days: 1, due: 2400 })
  expect(due(long, false, 2025)).toEqual({ due: 0, days: 0, missing: 0 })
})

test('Nur was der Arbeitgeber nicht steuerfrei gezahlt hat, zählt', () => {
  const paid: PaidMeals = { id: 'meals-2026', updatedAt: '', kind: 'meals', year: 2026, paid: 10_000, breakfast: false }
  expect(yearTotal([paid], noSettings, 2026, undefined, 12_600)).toMatchObject({ meals: 2600, total: 2600 })
  expect(yearTotal([paid], noSettings, 2026, undefined, 9000).meals).toBe(0)
  expect(yearTotal([], noSettings, 2026, undefined, 12_600).meals).toBe(0)
})
