import 'fake-indexeddb/auto'
import { expect, test, vi } from 'vitest'
import { createFullBackup, mergeExpenses, parseBackup } from '../src/backup'
import { db, saveExpense } from '../src/db'
import { emptyCost, emptyTrip, noSettings, openTours, toCents, toursOf, yearTotal, type TravelSettings, type Trip } from '../src/expenses'
import { emptyFlight, type Flight } from '../src/model'
import { connect, sync } from '../src/sync'

const settings: TravelSettings = { ...noSettings, km: 100 }
const trip = (change: Partial<Trip> = {}): Trip => ({ ...emptyTrip(settings, '2026-03-01'), to: '2026-03-03', title: 'AAA-BBB-AAA', ...change })
const legs = (mode: Trip['there']['mode'], cost = 0) => ({ there: { mode, cost }, back: { mode, cost } })

test('Auto zur Home Base: einfache Strecke einmal je Tour, ohne Höchstbetrag', () => {
  expect(yearTotal([trip()], settings, 2026).travel).toBe(3800)
  expect(yearTotal(Array.from({ length: 200 }, () => trip()), settings, 2026)).toMatchObject({ travel: 760_000, above: 637_000 })
  expect(yearTotal([trip({ from: '2025-03-01', to: '2025-03-02' })], settings, 2025).travel).toBe(20 * 30 + 80 * 38)
})

test('Bahn: Pauschale bis 4.500 €, höhere Tickets im Jahr gehen vor', () => {
  expect(yearTotal([trip(legs('public', 1000))], settings, 2026).travel).toBe(3800)
  expect(yearTotal([trip(legs('public', 1000)), trip(legs('public', 5000))], settings, 2026).travel).toBe(12_000)
  expect(yearTotal(Array.from({ length: 200 }, () => trip(legs('public'))), settings, 2026).travel).toBe(450_000)
})

test('Flug: Tickets und der Weg zum Flughafen, gemischt mit Bahn je zur Hälfte', () => {
  expect(yearTotal([trip(legs('flight', 6000))], { ...settings, airportKm: 10 }, 2026).travel).toBe(12_380)
  expect(yearTotal([trip({ there: { mode: 'public', cost: 500 }, back: { mode: 'flight', cost: 6000 } })], settings, 2026).travel).toBe(7900)
})

test('Fehlende Entfernung wird gemeldet, Bahn zählt dann mit dem Ticket', () => {
  expect(yearTotal([trip(legs('public', 1000)), trip()], noSettings, 2026)).toMatchObject({ travel: 2000, missingKm: 4 })
})

test('Anderer Dienstort mit 0,30 € je gefahrenem Kilometer, Bewerbung getrennt', () => {
  const r = yearTotal([trip({ purpose: 'away', km: 50 }), trip({ purpose: 'application', ...legs('flight', 5000), hotel: 7000 })], settings, 2026)
  expect(r).toMatchObject({ travel: 3000, hotel: 0, applications: 17_000, total: 20_000 })
})

test('Pauschbetrag, Gewerkschaft und Jahreswechsel', () => {
  const union = { ...emptyCost('2026-05-01'), category: 'union' as const, amount: 20_000 }
  expect(yearTotal([union], settings, 2026).above).toBe(20_000)
  expect(yearTotal([{ ...union, date: '2025-05-01' }], settings, 2025).above).toBe(0)
  expect(yearTotal([union, { ...emptyCost('2026-05-01'), amount: 130_000 }], settings, 2026).above).toBe(27_000)
  const newYear = trip({ ...legs('flight', 5000), from: '2025-12-30', to: '2026-01-01', hotel: 1000 })
  expect(yearTotal([newYear], settings, 2025)).toMatchObject({ travel: 5000, hotel: 1000 })
  expect(yearTotal([newYear], settings, 2026)).toMatchObject({ travel: 5000, hotel: 0 })
})

test('Beträge in deutscher und englischer Schreibweise', () => {
  expect(['59,93', '59.9', '1.234,50', '1,234.50', '1.234', '7', '', '59,933', 'abc', '-5'].map(toCents))
    .toEqual([5993, 5990, 123450, 123450, null, 700, 0, null, null, null])
})

const flight = (date: string, dep: string, arr: string, off = '10:00', on = '18:00'): Flight => ({ ...emptyFlight(), date, dep, arr, off, on })

test('Touren aus dem Logbuch: Zwischenlandung, Nachtflug, anderer Startort, Simulator', () => {
  const tours = toursOf([
    flight('2026-03-01', 'XAAA', 'XBBB'), flight('2026-03-01', 'XBBB', 'XCCC', '19:00', '20:00'), flight('2026-03-04', 'XCCC', 'XAAA', '22:00', '07:00'),
    flight('2026-04-01', 'XDDD', 'XBBB'), flight('2026-04-03', 'XCCC', 'XDDD'),
    flight('2026-05-01', 'XEEE', 'XEEE'),
    { ...emptyFlight(), kind: 'fstd', date: '2026-06-01' }, { ...emptyFlight(), kind: 'fstd', date: '2026-06-02' },
  ], 'XAAA', icao => icao.slice(1))
  expect(tours).toEqual([
    { from: '2026-06-01', to: '2026-06-02', title: 'Simulator', purpose: 'away' },
    { from: '2026-04-01', to: '2026-04-03', title: 'DDD-BBB-DDD', purpose: 'away' },
    { from: '2026-03-01', to: '2026-03-05', title: 'AAA-BBB-CCC-AAA', purpose: 'base' },
  ])
  expect(openTours(tours, [trip({ from: '2026-03-05', to: '2026-03-05' }), trip({ from: '2026-04-02', deleted: true })])).toHaveLength(2)
})

test('Kosten kommen über eine eigene Datei auf das zweite Gerät und in die Sicherung', async () => {
  const files: Record<string, { sha: string; text: string }> = {}
  let puts = 0
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const path = url.replace('https://api.github.com/repos/me/data', '')
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
    if (path === '') return json({ private: true })
    if (path.startsWith('/git/blobs/')) return new Response(Object.values(files).find(f => f.sha === path.slice(11))!.text)
    const name = path.replace('/contents/', '')
    if (!name) return json(Object.entries(files).map(([name, f]) => ({ name, sha: f.sha })))
    if (init.method !== 'PUT') return files[name] ? json({ sha: files[name].sha }) : json({}, 404)
    files[name] = { sha: `sha${++puts}`, text: new TextDecoder().decode(Uint8Array.from(atob(JSON.parse(String(init.body)).content), c => c.charCodeAt(0))) }
    return json({})
  })
  await connect('me/data', 'key')
  await saveExpense({ ...trip(), id: 't' })
  await sync()
  await sync()
  expect(files['flugbuch.json'].text).not.toContain('expenses')
  const before = puts
  await sync()
  expect(puts).toBe(before)
  const backup = parseBackup(JSON.stringify(await createFullBackup()))
  await db.expenses.clear()
  await connect('me/data', 'key')
  await sync()
  expect((await db.expenses.get('t'))?.kind).toBe('trip')
  await db.expenses.clear()
  expect(await mergeExpenses(backup.expenses ?? [])).toBe(1)
})
