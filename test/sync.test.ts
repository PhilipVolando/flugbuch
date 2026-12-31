import 'fake-indexeddb/auto'
import { beforeEach, expect, test, vi } from 'vitest'
import { mergeBackup } from '../src/backup'
import { db, deleteFlight, saveFlight } from '../src/db'
import { emptyFlight } from '../src/model'
import { connect, saveCalendarUrl, sync } from '../src/sync'
import { belongs } from '../src/track'

let files: Record<string, { sha: string; text: string }>
let isPrivate: boolean
let conflicts: number
let puts: number

/** Nachgebildetes GitHub mit den vier verwendeten Aufrufen. */
const github = async (url: string, init: RequestInit) => {
  const path = url.replace('https://api.github.com/repos/me/data', '')
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
  if (path === '') return json({ private: isPrivate })
  if (path.startsWith('/git/blobs/'))
    return new Response(Object.values(files).find(f => f.sha === path.slice(11))!.text)
  const name = path.replace('/contents/', '')
  if (!name) return json(Object.entries(files).map(([name, f]) => ({ name, sha: f.sha })))
  if (init.method !== 'PUT') return files[name] ? json({ sha: files[name].sha }) : json({}, 404)
  const body = JSON.parse(String(init.body))
  if (conflicts-- > 0) return json({}, 409)
  if (files[name]?.sha !== body.sha) return json({}, 409)
  puts++
  files[name] = { sha: `sha${puts}`, text: new TextDecoder().decode(Uint8Array.from(atob(body.content), c => c.charCodeAt(0))) }
  return json({})
}

const clearDevice = async () => { await db.flights.clear(); await db.aircraft.clear(); await db.defaults.clear(); await db.signatures.clear(); await db.tracks.clear() }
const flight = { ...emptyFlight(), id: 'a', remarks: 'Übung' }

beforeEach(async () => {
  files = {}; isPrivate = true; conflicts = 0; puts = 0
  vi.stubGlobal('fetch', github)
  await clearDevice()
  await connect('me/data', 'key')
})

test('Eintrag und Löschung kommen auf dem zweiten Gerät an', async () => {
  await saveFlight(flight)
  await sync()
  await clearDevice()
  await sync()
  expect((await db.flights.get('a'))?.remarks).toBe('Übung')
  await new Promise(r => setTimeout(r, 5))
  await deleteFlight('a')
  await sync()
  await clearDevice()
  await sync()
  expect((await db.flights.get('a'))?.deleted).toBe(true)
})

test('Ohne Änderung wird nichts geschrieben, bei Konflikt neu versucht', async () => {
  conflicts = 1
  await saveFlight(flight)
  await sync()
  expect(puts).toBe(1)
  await sync()
  expect(puts).toBe(1)
  expect((await db.connection.get('github'))?.error).toBe('')
})

test('Schlüssel landet nicht im Repository, öffentliches Repository wird abgelehnt', async () => {
  await db.connection.update('github', { token: 'GEHEIM' })
  await saveFlight(flight)
  await sync()
  expect(files['flugbuch.json'].text).not.toContain('GEHEIM')
  isPrivate = false
  await expect(connect('me/data', 'key')).rejects.toThrow('public')
})

test('Kalender-Link wird abgelegt, ungültiger abgelehnt', async () => {
  conflicts = 1
  await saveCalendarUrl(' webcal://example.org/a.ics ')
  expect(files['kalender-url.txt'].text).toBe('https://example.org/a.ics\n')
  await expect(saveCalendarUrl('http://example.org/a.ics')).rejects.toThrow('https://')
})

test('Verbinden unterscheidet falschen Schlüssel und fehlenden Zugriff', async () => {
  vi.stubGlobal('fetch', async () => new Response('{}', { status: 401 }))
  await expect(connect('me/data', 'x')).rejects.toThrow('does not recognise')
  vi.stubGlobal('fetch', async () => new Response('{}', { status: 404 }))
  await expect(connect('me/data', 'x')).rejects.toThrow('not selected')
})

test('Bestätigter Flug geht vor einen neueren Entwurf', async () => {
  const draft = { registration: 'D-TEST', type: '' }
  await db.flights.put({ ...flight, updatedAt: '2026-01-01T00:00:00.000Z' })
  const backup = (f: object) => ({
    app: 'flugbuch' as const, version: 1 as const, createdAt: '', aircraft: [], defaults: [],
    flights: [{ ...flight, ...f }],
  })
  await mergeBackup(backup({ updatedAt: '2026-02-01T00:00:00.000Z', draft }))
  expect((await db.flights.get('a'))?.draft).toBeUndefined()
})

test('Unterschriften liegen in eigener Datei und werden nur bei Änderung geladen', async () => {
  await db.signatures.put({ id: 'a', updatedAt: '2026-01-01T00:00:00.000Z', png: 'AAAA' })
  await saveFlight(flight)
  await sync()
  expect(files['flugbuch.json'].text).not.toContain('AAAA')
  expect(files['signatures.json'].text).toContain('AAAA')
  await sync()
  expect(puts).toBe(2)
  expect((await db.connection.get('github'))?.signatureSha).toBe(files['signatures.json'].sha)
  await clearDevice()
  await connect('me/data', 'key')
  await sync()
  expect((await db.signatures.get('a'))?.png).toBe('AAAA')
})

test('Gelandeter Entwurf fordert Zeiten an, nur mit Flugnummer und Datum', async () => {
  const date = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10)
  await saveFlight({ ...flight, date, flightNumber: 'XX100', off: '08:00', on: '10:00', crew: 'CP Erika Muster', draft: { registration: '', type: '' } })
  await sync()
  expect(Object.keys(JSON.parse(files['flugzeiten-anfrage.json'].text))).toEqual([`XX100 ${date}`])
  expect(files['flugzeiten-anfrage.json'].text).not.toContain('Muster')
  const before = puts
  await sync()
  expect(puts).toBe(before)
})

test('Neue Flugspur wird übernommen, abgeglichen und nur beim passenden Flug gezeigt', async () => {
  const date = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10)
  const flown = { ...flight, flightNumber: 'XX100', date, dep: 'XAAA', arr: 'XBBB', off: '08:00', on: '10:00' }
  await saveFlight(flown)
  await sync()
  expect(Object.keys(JSON.parse(files['flugzeiten-anfrage.json'].text))).toEqual([`XX100 ${date}`])
  const track = { source: 'Test', takeoff: `${date}T08:10:00Z`, landing: `${date}T09:50:00Z`, line: [50000, 8000, 40000, 3000] }
  files['flugzeiten.json'] = { sha: 'times', text: JSON.stringify({ [`XX100 ${date}`]: { asked: new Date().toISOString(), flights: [
    { dep: 'XAAA', arr: 'XBBB', registration: '', off: '', on: '', scheduledOff: '', scheduledOn: '', diverted: false, cancelled: false, track }] } }) }
  await sync()
  const saved = await db.tracks.get('a')
  expect(saved).toMatchObject({ ...track, dep: 'XAAA', date })
  expect(JSON.parse(files['tracks.json'].text)).toEqual([saved])
  expect(belongs(saved, flown)).toBe(true)
  expect(belongs(saved, { ...flown, dep: 'XCCC' })).toBe(false)

  const before = puts
  await sync()
  expect(puts).toBe(before)

  // anderes Gerät
  await clearDevice()
  await connect('me/data', 'key')
  await sync()
  expect(await db.tracks.get('a')).toEqual(saved)
})
