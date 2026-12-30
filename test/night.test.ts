import { expect, test } from 'vitest'
import { alongRoute, nightMinutes, nightMovements, sunElevation, type Position } from '../src/night'

// Vergleichswerte aus der Python-Bibliothek astral, ohne Refraktion.
const reference: [string, number, number, number][] = [
  ['2026-01-14T05:30', 50.03, 8.56, -16.90],
  ['2026-06-21T20:15', 50.03, 8.56, -5.07],
  ['2026-09-10T18:00', 50.03, 8.56, -2.33],
  ['2026-01-14T05:30', 43.68, -79.63, -67.61],
  ['2026-06-21T20:15', 43.68, -79.63, 49.01],
  ['2026-09-10T18:00', 43.68, -79.63, 49.82],
  ['2026-01-14T05:30', -33.9, 151.2, 43.19],
  ['2026-06-21T20:15', -33.9, 151.2, -9.35],
  ['2026-09-10T18:00', -33.9, 151.2, -25.76],
  ['2026-01-14T05:30', 64.1, -21.9, -32.70],
  ['2026-06-21T20:15', 64.1, -21.9, 16.19],
  ['2026-09-10T18:00', 64.1, -21.9, 13.36],
]
test.each(reference)('Sonnenhöhe %s %f %f', (time, lat, lon, expected) => {
  expect(Math.abs(sunElevation(Date.parse(`${time}:00Z`), [lat, lon]) - expected)).toBeLessThan(0.1)
})

const fra: Position = [50.03, 8.56]
const far: Position = [43.68, -79.63]

test('Großkreis beginnt und endet an den Flugplätzen', () => {
  expect(alongRoute(fra, far, 0)[0]).toBeCloseTo(fra[0])
  expect(alongRoute(fra, far, 1)[1]).toBeCloseTo(far[1])
  expect(alongRoute(fra, far, 0.5)[0]).toBeGreaterThan(55)
})

test('Tagflug, Nachtflug und gemischter Flug', () => {
  expect(nightMinutes('2026-06-21', '10:00', 60, fra, fra)).toBe(0)
  expect(nightMinutes('2026-01-14', '00:00', 120, fra, fra)).toBe(120)
  const mixed = nightMinutes('2026-02-01', '20:00', 450, far, fra)
  expect(mixed).toBeGreaterThan(300)
  expect(mixed).toBeLessThan(450)
})

test('Start und Landung: Tag oder Nacht am jeweiligen Ort', () => {
  expect(nightMovements('2026-06-21', '12:00', 60, [50, 8], [50, 8])).toEqual({ takeoff: false, landing: false })
  expect(nightMovements('2026-12-21', '12:00', 600, [50, 8], [50, 8])).toEqual({ takeoff: false, landing: true })
  expect(nightMovements('2026-12-21', '02:00', 600, [50, 8], [50, 8])).toEqual({ takeoff: true, landing: false })
})
