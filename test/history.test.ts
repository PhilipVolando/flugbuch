import { expect, test } from 'vitest'
import { flightTimeLimits } from '../src/limits'
import { emptyFlight, type Flight } from '../src/model'

const flight = (date: string, total: number, planned = false): Flight => ({
  ...emptyFlight(), date, off: '10:00', on: `${10 + total / 60}:00`, total,
  ...(planned && { draft: { registration: '', type: '' } }),
})

test('Verlauf: gleitendes Fenster, Jahreswechsel, geplante Einträge erst ab heute', () => {
  const today = '2026-01-20'
  const [days, year, months] = flightTimeLimits(
    [flight('2025-12-30', 120), flight('2026-01-10', 180), flight('2026-01-25', 240, true)], today)
  const at = (l: typeof days, date: string, planned = false) => l.history().find(d => d.date === date && d.planned === planned)?.minutes
  expect(at(days, '2025-12-30')).toBe(120)
  expect(at(days, '2026-01-10')).toBe(300)
  expect(at(days, today)).toBe(days.done)
  expect(at(days, '2026-01-25', true)).toBe(days.peak)
  expect(at(days, '2026-01-25', true)).toBe(300 + 240)
  expect(at(year, '2025-12-31')).toBe(120)
  expect(at(year, '2026-01-01')).toBe(0)
  expect(at(year, today)).toBe(180)
  expect(at(months, today)).toBe(months.done)
  expect(days.history()).toHaveLength(22 + 6)
})

test('Verlauf ohne Einträge enthält nur heute', () => {
  expect(flightTimeLimits([], '2026-01-20')[0].history().map(d => d.date)).toEqual(['2026-01-20', '2026-01-20'])
})
