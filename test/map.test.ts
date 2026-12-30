import { expect, test } from 'vitest'
import { project, routeLine } from '../src/map'
import { emptyFlight, endOf, returnFlight } from '../src/model'

test('Karte: Nullpunkt in der Mitte, Norden oben', () => {
  expect(project([0, 0]).map(v => Math.round(v))).toEqual([180, 180])
  expect(project([50, 8])[1]).toBeLessThan(180)
})

test('Karte: Strecke über die Datumsgrenze springt nicht', () => {
  const line = routeLine([35.76, 140.39], [33.94, -118.41])
  for (let i = 1; i < line.length; i++) expect(Math.abs(line[i][0] - line[i - 1][0])).toBeLessThan(20)
})

test('Rückflug übernimmt Strecke, Flugzeug und Crew, aber keine Zeiten', () => {
  const f = { ...emptyFlight(), date: '2026-12-31', dep: 'EDDF', arr: 'KJFK', off: '20:00', on: '04:30', aircraftId: 'DABCD',
    operation: 'MP' as const, picName: 'Erika Muster', crew: 'CP Erika Muster', total: 510, copilot: 510, night: 300,
    landingsNight: 1, flightNumber: 'XX100', report: '18:45', remarks: 'x' }
  expect(endOf(f)).toBe('2027-01-01T04:30')
  const back = returnFlight(f)
  expect(back).toMatchObject({ date: '2027-01-01', dep: 'KJFK', arr: 'EDDF', aircraftId: 'DABCD', operation: 'MP',
    picName: 'Erika Muster', crew: 'CP Erika Muster', off: '', on: '', total: 0, night: 0, landingsNight: 0, flightNumber: '', remarks: '' })
  expect(back.id).not.toBe(f.id)
  expect(back.report).toBeUndefined()
})
