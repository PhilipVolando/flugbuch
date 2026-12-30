import 'fake-indexeddb/auto'
import { beforeEach, expect, test, vi } from 'vitest'
import { createBackup, mergeBackup, parseBackup } from '../src/backup'
import { db, deleteFlight, saveFlight } from '../src/db'
import { lookupAircraft } from '../src/lookup'
import { aircraftKey, blockTime, formatMinutes, totals, validate, type Flight } from '../src/model'

const flight: Flight = {
  id: 'a', updatedAt: '2026-01-01T00:00:00.000Z', kind: 'flight', date: '2026-01-01',
  flightNumber: '', dep: 'AAA', off: '20:00', arr: 'BBB', on: '03:30', aircraftId: 'DTEST', operation: 'MP',
  total: 450, picName: 'Test', crew: '', landingsDay: 0, landingsNight: 1, night: 450, ifr: 450,
  pic: 0, copilot: 450, dual: 0, instructor: 0, remarks: '',
}

beforeEach(async () => { await db.flights.clear(); await db.aircraft.clear() })

test('Blockzeit, auch über Mitternacht UTC', () => {
  expect(blockTime('08:15', '16:40')).toBe(505)
  expect(blockTime('20:00', '03:30')).toBe(450)
  expect(formatMinutes(450)).toBe('7:30')
})

test('Kennung mit und ohne Bindestrich ist dasselbe Flugzeug', () => {
  expect(aircraftKey('d-test ')).toBe(aircraftKey('DTEST'))
})

test('Prüfung meldet fehlende und zu lange Zeiten', () => {
  expect(validate(flight)).toEqual([])
  expect(validate({ ...flight, copilot: 0 })).toEqual(['Function time is missing.'])
  expect(validate({ ...flight, night: 500 })).toEqual(['Night time is longer than the total time.'])
})

test('Simulatorzeit zählt nicht zur Flugzeit', () => {
  const t = totals([flight, { ...flight, id: 'b', kind: 'fstd', total: 240 }])
  expect([t.total, t.fstd, t.landings]).toEqual([450, 240, 1])
})

test('PICUS zählt nur Co-pilot-Zeit mit Vermerk', () => {
  const picus = { ...flight, id: 'b', pic: 0, copilot: 200, remarks: 'PICUS\nLine check' }
  expect(totals([flight, picus]).picus).toBe(200)
})

test('Sicherung wiederherstellen; der neuere Stand gewinnt', async () => {
  await saveFlight(flight)
  const backup = parseBackup(JSON.stringify(await createBackup()))
  await db.flights.clear()
  expect(await mergeBackup(backup)).toBe(1)
  await new Promise(r => setTimeout(r, 5))
  await deleteFlight('a')
  expect(await mergeBackup(backup)).toBe(0)
  expect((await db.flights.get('a'))?.deleted).toBe(true)
  expect(() => parseBackup('{"app":"x"}')).toThrow()
})

test('Typ-Abfrage: gefunden, unbekannt, offline', async () => {
  const reply = (status: number, body: unknown) =>
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(body), { status }))
  reply(200, { response: { aircraft: { type: 'A330 941', icao_type: 'A339', manufacturer: 'Airbus' } } })
  expect(await lookupAircraft('D-TEST')).toEqual(
    { status: 'found', manufacturer: 'Airbus', type: 'A330 941', icaoType: 'A339' })
  reply(404, { response: 'unknown aircraft' })
  expect((await lookupAircraft('D-TEST')).status).toBe('unknown')
  vi.stubGlobal('fetch', async () => { throw new TypeError('offline') })
  expect((await lookupAircraft('D-TEST')).status).toBe('offline')
})
