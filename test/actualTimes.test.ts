import { expect, test } from 'vitest'
import { addRequests, dueRequests, manualLimit, matching, requestKey, withinReach, type Actual, type Result } from '../src/actualTimes'
import { emptyFlight, type Flight } from '../src/model'

const now = Date.parse('2026-03-10T12:00:00Z')
const flight = (extra: Partial<Flight> = {}): Flight => ({ ...emptyFlight(), flightNumber: 'XX100', dep: 'XAAA', arr: 'XBBB',
  date: '2026-03-09', off: '22:00', on: '06:00', scheduled: { off: '22:00', on: '06:00' }, draft: { registration: '', type: '' }, ...extra })
const actual = (extra: Partial<Actual> = {}): Actual => ({ dep: 'XAAA', arr: 'XBBB', registration: '', off: '2026-03-09T22:04:00Z',
  on: '2026-03-10T06:11:00Z', scheduledOff: '', scheduledOn: '', diverted: false, cancelled: false, ...extra })
const result = (...flights: Actual[]): Result => ({ asked: '', flights })
const key = 'XX100 2026-03-09'
const track = { source: 'Test', takeoff: '2026-03-09T22:15:00Z', landing: '2026-03-10T06:02:00Z', line: [50000, 8000, 40000, 3000] }

test('Schlüssel nur aus gültiger Flugnummer und Datum', () => {
  expect(requestKey({ flightNumber: ' xx 100', date: '2026-03-09' })).toBe(key)
  expect(requestKey({ flightNumber: '', date: '2026-03-09' })).toBeNull()
  expect(requestKey({ flightNumber: 'XX100/../a', date: '2026-03-09' })).toBeNull()
  expect(requestKey({ flightNumber: 'XX100', date: '' })).toBeNull()
})

test('Zeitraum: heute bis 9 Tage zurück', () => {
  expect(['2026-03-11', '2026-03-10', '2026-03-01', '2026-02-28'].map(d => withinReach(d, now))).toEqual([false, true, true, false])
})

test('Angefragt werden nur gelandete Flüge', () => {
  expect(dueRequests([flight()], {}, {}, now)).toEqual([key])
  expect(dueRequests([flight()], {}, {}, Date.parse('2026-03-10T06:55:00Z'))).toEqual([])
  expect(dueRequests([flight()], {}, {}, Date.parse('2026-03-10T07:05:00Z'))).toEqual([key])
  expect(dueRequests([flight({ deleted: true }), flight({ kind: 'duty' }), flight({ flightNumber: '' })], {}, {}, now)).toEqual([])
})

test('Keine neue Anfrage bei vollständigem Ergebnis, sonst erst nach einer Stunde', () => {
  expect(dueRequests([flight()], { [key]: result(actual({ track })) }, {}, now)).toEqual([])
  const partial = { [key]: result(actual({ on: '' })) }
  expect(dueRequests([flight()], partial, { [key]: '2026-03-10T11:10:00Z' }, now)).toEqual([])
  expect(dueRequests([flight()], partial, { [key]: '2026-03-10T10:55:00Z' }, now)).toEqual([key])
})

test('Fehlt nur die Flugspur, folgt die nächste Anfrage erst nach einem Tag', () => {
  const times = { [key]: result(actual()) }
  const confirmed = flight({ draft: undefined })
  expect(dueRequests([confirmed], {}, {}, now)).toEqual([key])
  expect(dueRequests([confirmed], {}, {}, now, new Set([confirmed.id]))).toEqual([])
  for (const f of [flight(), confirmed]) {
    expect(dueRequests([f], times, { [key]: '2026-03-10T10:00:00Z' }, now)).toEqual([])
    expect(dueRequests([f], times, { [key]: '2026-03-09T11:00:00Z' }, now)).toEqual([key])
  }
  expect(dueRequests([confirmed], { [key]: result(actual({ cancelled: true })) }, {}, now)).toEqual([])
})

test('Alte Anfragen fallen weg', () => {
  expect(addRequests({ 'XX1 2026-01-01': 'a', 'XX2 2026-03-08': 'b' }, [key], now))
    .toEqual({ 'XX2 2026-03-08': 'b', [key]: '2026-03-10T12:00:00.000Z' })
})

test('Bei mehreren Strecken zählt der Abflugort', () => {
  const r = result(actual({ dep: 'XCCC' }), actual())
  expect(matching(r, 'XAAA')?.dep).toBe('XAAA')
  expect(matching(r, 'XDDD')).toBeUndefined()
  expect(matching(r, '')).toBeUndefined()
  expect(matching(result(actual()), '')?.dep).toBe('XAAA')
})

test('Eigene Abfragen: höchstens 3 innerhalb von 5 Minuten', () => {
  const minute = 60_000
  expect(manualLimit([now - 6 * minute, now - 2 * minute, now - minute], now)).toEqual({ recent: [now - 2 * minute, now - minute], wait: 0 })
  expect(manualLimit([now - 4 * minute, now - 2 * minute, now - minute], now).wait).toBe(minute)
})
