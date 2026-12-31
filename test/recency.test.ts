import { expect, test } from 'vitest'
import { emptyFlight, type Aircraft, type Flight } from '../src/model'
import { recency, sameRating } from '../src/recency'

const plane = (id: string, icaoType: string, fstd = false): Aircraft => ({ id, updatedAt: '', registration: id, manufacturer: '', type: '', icaoType, fstd })
const aircraft = [plane('DABCD', 'A339'), plane('DEFGH', 'A333'), plane('SIM1', 'A339', true), plane('DIJKL', 'C525')]
const flown = (date: string, extra: Partial<Flight> = {}): Flight =>
  ({ ...emptyFlight(), date, off: '08:00', on: '10:00', aircraftId: 'DABCD', pf: true, takeoffsDay: 1, takeoffsNight: 0, landingsDay: 1, ...extra })
const plan = (date: string, extra: Partial<Flight> = {}): Flight =>
  ({ ...emptyFlight(), date, off: '08:00', on: '10:00', dep: 'XAAA', arr: 'XBBB', draft: { registration: '', type: 'A339' }, ...extra })
const past = [flown('2026-10-16'), flown('2026-11-20'), flown('2026-12-20')]
const at = (flights: Flight[], now = '2026-12-31T12:00') => recency(flights, aircraft, now)[0]

test('Letzter gültiger Tag, fehlende Landung und letzte Gelegenheit', () => {
  const r = at([...past, plan('2027-01-04'), plan('2027-01-11'), plan('2027-01-17')])
  expect([r.validUntil, r.current, r.needed, r.attention]).toEqual(['2027-01-14', true, 1, true])
  expect(r.chances.map(f => f.date)).toEqual(['2027-01-04', '2027-01-11'])
  expect(r.next?.date).toBe('2027-01-17')
})

test('Am 90. Tag noch gültig, am 91. nicht mehr', () => {
  expect(at(past, '2027-01-14T23:59').current).toBe(true)
  expect(at(past, '2027-01-15T00:00')).toMatchObject({ current: false, needed: 1 })
})

test('Fallen zwei Landungen am selben Tag weg, fehlen zwei', () => {
  expect(at([flown('2026-10-16', { takeoffsDay: 2, landingsDay: 2 }), flown('2026-12-20')]).needed).toBe(2)
})

test('PM zählt nicht, Simulator und Varianten desselben Musters zählen, andere Muster nicht', () => {
  expect(at([...past, flown('2026-12-28', { pf: false })]).validUntil).toBe('2027-01-14')
  expect(at([...past, flown('2026-12-28', { kind: 'fstd', aircraftId: 'SIM1', pf: undefined })]).validUntil).toBe('2027-02-18')
  expect(at([...past, flown('2026-12-28', { aircraftId: 'DEFGH' })]).validUntil).toBe('2027-02-18')
  expect(at([...past, flown('2026-12-28', { aircraftId: 'DIJKL' }), plan('2027-01-04')]).validUntil).toBe('2027-01-14')
  expect([sameRating('A20N', 'A321'), sameRating('A320', 'A339')]).toEqual([true, false])
})

test('Fehlende Starts begrenzen, ältere Einträge ohne Starts zählen nach Landungen', () => {
  expect(at([...past, flown('2026-12-28', { takeoffsDay: 0 })]).validUntil).toBe('2027-01-14')
  expect(at(past.map(f => ({ ...f, takeoffsDay: undefined, takeoffsNight: undefined }))).validUntil).toBe('2027-01-14')
})

test('Landung nach Mitternacht zählt am Folgetag, ein Flug über den Ablauf hinaus nicht als Gelegenheit', () => {
  const r = at([...past, plan('2027-01-14', { off: '22:00', on: '05:00' })])
  expect([r.chances.length, r.next?.date]).toEqual([0, '2027-01-14'])
})

test('Ruhig, solange der Dienstplan vor dem Ablauf endet und mehr als 30 Tage bleiben', () => {
  const fresh = ['2026-12-20', '2026-12-22', '2026-12-28'].map(d => flown(d))
  expect(at([...fresh, plan('2027-01-17')]).attention).toBe(false)
  expect(at([...fresh, plan('2027-03-25')]).attention).toBe(true)
})

test('Noch nie drei Landungen, und ohne Flüge keine Karte', () => {
  expect(at([flown('2026-12-20')])).toMatchObject({ validUntil: undefined, current: false, needed: 2 })
  expect(recency([], aircraft, '2026-12-31T12:00')).toEqual([])
})
