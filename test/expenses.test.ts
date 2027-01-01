import 'fake-indexeddb/auto'
import { expect, test, vi } from 'vitest'
import { createFullBackup, mergeExpenses, parseBackup } from '../src/backup'
import { db, saveExpense } from '../src/db'
import { emptyCost, emptyPass, emptyRoom, emptyTrip, mealsFor, laundryCost, legCost, noSettings, phoneShare, toCents, yearTotal, type TravelSettings, type Trip } from '../src/expenses'
import { germany, mealRate } from '../src/mealRates'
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

test('Zubringer mit ÖPNV und Zeitkarte: im Jahr zählt der höhere Wert, Zuschuss mindert ihn', () => {
  const s: TravelSettings = { ...settings, airportKm: 8 }
  const flights = Array.from({ length: 140 }, () => trip(legs('flight', 6000)))
  const pass = { ...emptyPass(2026), price: 6300 }
  expect(yearTotal(flights, s, 2026).travel).toBe(140 * 12_000 + 42_560)
  expect(yearTotal([...flights, pass], s, 2026)).toMatchObject({ travel: 140 * 12_000 + 75_600, distance: 42_560, tickets: 75_600 })
  expect(yearTotal([...flights, { ...pass, from: '2026-11', refund: 1000 }], s, 2026).travel).toBe(140 * 12_000 + 42_560 - 2000)
  // Die Bahnfahrt zur Home Base gehört in denselben Vergleich, eine Karte ohne jede Fahrt zählt nicht.
  expect(yearTotal([trip(legs('public', 1000)), pass], s, 2026).travel).toBe(77_600)
  expect(yearTotal([trip(), pass], s, 2026).travel).toBe(3800)
})

test('Tickets werden mit der gesamten Pauschale verglichen, auch mit der fürs Auto (BMF, Beispiele 6 bis 8)', () => {
  const leg = { mode: 'flight' as const, cost: 0, onward: { mode: 'public' as const, cost: 0, km: 22 } }
  const s: TravelSettings = { ...settings, airportKm: 3, airportMode: 'car' }
  const year = (price: number, km = 22) => yearTotal([...Array.from({ length: 220 }, () => trip({ there: { ...leg, onward: { ...leg.onward, km } }, back: { ...leg, onward: { ...leg.onward, km } } })), { ...emptyPass(2026), price }], s, 2026).travel
  expect(year(15_000)).toBe(220 * 25 * 38)
  expect(year(20_000)).toBe(240_000)
  expect(year(15_000, 70)).toBe(220 * 3 * 38 + 450_000)
  // Auch ein Ticket ohne Entfernung gehört in den Vergleich.
  expect(yearTotal([trip(), trip({ ...legs('public', 500), km: 0 })], settings, 2026).travel).toBe(3800)
})

test('Zweitwohnung: 1.000 € je Monat im Jahresschnitt, Stellplatz dazu, eine Heimfahrt je Woche ohne Höchstbetrag', () => {
  const room = { ...emptyRoom('2026-01'), to: '2026-06', rent: 120_000, parking: 5000, household: true }
  const cheap = { ...emptyRoom('2026-07'), rent: 90_000, household: true }
  expect(yearTotal([room], settings, 2026).room).toBe(6 * 105_000)
  expect(yearTotal([room, cheap], settings, 2026).room).toBe(12 * 100_000 + 6 * 5000)
  expect(yearTotal([room, cheap], settings, 2026, '2026-07').room).toBe(7 * 100_000 + 6 * 5000)
  // Montag, 2.3. und Donnerstag, 5.3. liegen in einer Woche, es zählen die teuersten Tickets. Sonntag, 1.3. gehört zur Woche davor.
  const trips = [trip({ ...legs('flight', 3000), from: '2026-03-01', to: '2026-03-01' }), trip({ ...legs('flight', 5000), from: '2026-03-02', to: '2026-03-03' }), trip({ ...legs('flight', 9000), from: '2026-03-05', to: '2026-03-06' })]
  expect(yearTotal([...trips, room], settings, 2026).travel).toBe(6000 + 18_000)
  expect(yearTotal([...trips, { ...room, household: false }], settings, 2026)).toMatchObject({ room: 0, travel: 34_000 })
  expect(yearTotal([trip({ ...legs('public'), km: 20_000 }), room], settings, 2026).travel).toBe(760_000)
})

test('Taxi und Carsharing: zur Home Base nur die Entfernung, sonst die Rechnung', () => {
  const s: TravelSettings = { ...settings, airportKm: 8 }
  const shared = { mode: 'flight' as const, cost: 6000, access: { mode: 'shared' as const, cost: 1500 } }
  const pass = { ...emptyPass(2026), price: 6300 }
  expect(yearTotal([trip({ there: shared, back: { mode: 'flight', cost: 6000 } }), pass], s, 2026).travel).toBe(12_000 + 75_600)
  expect(yearTotal([trip({ there: shared, back: shared, purpose: 'away' })], s, 2026).travel).toBe(15_000)
  expect(yearTotal([trip(legs('shared', 9000))], s, 2026).travel).toBe(3800)
  expect([legCost(shared, 'base'), legCost(shared, 'away')]).toEqual([6000, 7500])
})

test('Weiterfahrt vom Zielflughafen zählt mit, bis 2025 gemeinsam für die ersten 20 km', () => {
  const there = { mode: 'flight' as const, cost: 0, onward: { mode: 'car' as const, cost: 0, km: 12 } }
  const s: TravelSettings = { ...settings, airportKm: 15, airportMode: 'car' }
  expect(yearTotal([trip({ there, back: there })], s, 2026).travel).toBe(27 * 38)
  expect(yearTotal([trip({ there, back: there, from: '2025-03-01', to: '2025-03-02' })], s, 2025).travel).toBe(20 * 30 + 7 * 38)
  expect(yearTotal([trip({ there, back: there, purpose: 'away' })], s, 2026).travel).toBe(2 * 27 * 30)
})

test('Verpflegungspauschale im Inland und nach Ort', () => {
  const sum = (from: string, to: string, rate = germany) => mealsFor({ from, to }, rate)
  expect([sum('2026-03-01', '2026-03-01'), sum('2026-03-01', '2026-03-02'), sum('2026-03-28', '2026-03-30')]).toEqual([1400, 2800, 5600])
  const iata = { AMS: 'EHAM', JFK: 'KJFK', MUC: 'EDDM' }
  expect(['', 'MUC', 'JFK', 'KSEA', 'NYC', 'XXX'].map(p => mealRate(p, '2026-05-01', iata)?.full)).toEqual([2800, 2800, 6600, 5900, 6600, undefined])
  expect(['MUC', 'JFK', 'KSEA', 'EGLL', 'EGPH', 'LFPG', 'LGAV', 'LEMD', 'ESSA'].map(p => mealRate(p, '2027-05-01', iata)?.full)).toEqual([2800, 8700, 5700, 8600, 8600, 6600, 4700, 4200, 7700])
  expect(mealRate('AMS', '2028-05-01', iata)).toBeUndefined()
  expect(mealRate('AMS', '2024-05-01', iata)).toBeUndefined()
  expect(yearTotal([trip({ purpose: 'away', ...legs('none'), meals: 5600 })], settings, 2026)).toMatchObject({ costs: 5600, total: 5600 })
})

test('Pauschalen: Telefonanteil und Wäsche nach Haushaltsgröße', () => {
  expect([phoneShare(3000, 12), phoneShare(15_000, 12)]).toEqual([7200, 24_000])
  expect(laundryCost({ kg: 100, people: 1, wash: 'warm', dry: 'none', iron: false })).toBe(7600)
  expect(laundryCost({ kg: 50, people: 2, wash: 'easy', dry: 'condenser', iron: true })).toBe(4950)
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
  await saveExpense({ ...emptyPass(2026), id: 'p' })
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
  expect((await db.expenses.get('p'))?.kind).toBe('pass')
  await db.expenses.clear()
  expect(await mergeExpenses(backup.expenses ?? [])).toBe(2)
})
