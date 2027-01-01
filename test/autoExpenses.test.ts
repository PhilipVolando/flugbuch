import { expect, test } from 'vitest'
import { buildTrips, changeTicket, gapsOf, toursOf } from '../src/autoExpenses'
import { emptyPass, emptyRoom, emptyTrip, noSettings, settingsAt, yearTotal, type Expense, type Pass, type TravelSettings, type Trip } from '../src/expenses'
import { emptyFlight, type Flight } from '../src/model'

let n = 0
const flight = (date: string, dep: string, arr: string, off = '10:00', on = '18:00', change: Partial<Flight> = {}): Flight =>
  ({ ...emptyFlight(), id: `f${++n}`, operation: 'MP', date, dep, arr, off, on, ...change })
const sim = (date: string): Flight => ({ ...emptyFlight(), id: `s${date}`, kind: 'fstd', date })
const standby = (date: string): Flight => ({ ...emptyFlight(), id: `r${date}`, kind: 'duty', dutyType: 'standby', date, off: '06:00', on: '18:00', draft: { registration: '', type: '' } })
const code = (icao: string) => icao.slice(1)
const setup: TravelSettings = { ...noSettings, id: 'settings-2026', from: '2026-01-01', commute: true, mode: 'flight', airportKm: 10, simElsewhere: true }
const build = (expenses: Expense[], flights: Flight[], today = '2026-12-31') => buildTrips(expenses, flights, 'XAAA', code, today)
const tour = (from = '2026-03-01', to = '2026-03-03') => [flight(from, 'XAAA', 'XBBB'), flight(to, 'XBBB', 'XAAA')]

test('Touren aus dem Logbuch: Zwischenlandung, Nachtflug, anderer Startort, Simulator', () => {
  const tours = toursOf([
    flight('2026-03-01', 'XAAA', 'XBBB'), flight('2026-03-01', 'XBBB', 'XCCC', '19:00', '20:00'), flight('2026-03-04', 'XCCC', 'XAAA', '22:00', '07:00'),
    flight('2026-04-01', 'XDDD', 'XBBB'), flight('2026-04-03', 'XCCC', 'XDDD'),
    flight('2026-05-01', 'XEEE', 'XEEE'), flight('2026-05-02', 'XEEE', 'XFFF', '10:00', '11:00', { operation: 'SP_SE' }),
    sim('2026-06-01'), sim('2026-06-02'),
  ], 'XAAA', code)
  expect(tours.map(t => [t.from, t.to, t.title, t.purpose, t.done])).toEqual([
    ['2026-06-01', '2026-06-02', 'Simulator', 'away', true],
    ['2026-04-01', '2026-04-03', 'DDD-BBB-DDD', 'away', true],
    ['2026-03-01', '2026-03-05', 'AAA-BBB-CCC-AAA', 'base', true],
  ])
})

test('Mehrere Umläufe an einem Tag sind ein Dienst, nach einer Ruhezeit beginnt ein neuer', () => {
  const day = [flight('2026-03-01', 'XAAA', 'XBBB', '05:00', '06:00'), flight('2026-03-01', 'XBBB', 'XAAA', '07:00', '08:00'),
    flight('2026-03-01', 'XAAA', 'XCCC', '09:00', '10:00'), flight('2026-03-01', 'XCCC', 'XAAA', '11:00', '12:00')]
  const next = [flight('2026-03-02', 'XAAA', 'XBBB', '05:00', '06:00'), flight('2026-03-02', 'XBBB', 'XAAA', '07:00', '08:00')]
  expect(toursOf([...day, ...next], 'XAAA', code).map(t => t.title)).toEqual(['AAA-BBB-AAA', 'AAA-BBB-AAA-CCC-AAA'])
})

test('Automatisch erst mit Einrichtung, ab ihrem Beginn und nach dem Rückflug', () => {
  const flights = [...tour('2025-12-01', '2025-12-03'), ...tour()]
  expect(build([{ ...setup, commute: undefined }], flights).items).toEqual([])
  const { items } = build([setup], flights)
  expect(items.map(i => [i.trip.from, i.trip.there.mode, i.needs])).toEqual([['2026-03-01', 'flight', ['there', 'back']]])
  expect(build([setup], tour().slice(0, 1), '2026-03-02').items).toEqual([])
  expect(build([setup], [tour()[0], { ...tour()[1], draft: { registration: '', type: '' } }], '2026-03-04').items).toEqual([])
})

test('Mit dem Auto fehlt nichts, ein eingetragener Preis von 0 € auch nicht', () => {
  const car = { ...setup, commute: false, mode: 'car' as const, km: 50 }
  const { items } = build([car], tour())
  expect(items[0].needs).toEqual([])
  expect(yearTotal(items.map(i => i.trip), car, 2026).travel).toBe(1900)
  const raw = build([setup], tour()).items[0].raw
  const free = { mode: 'flight' as const, cost: 0, known: true }
  const flights = tour()
  const id = build([setup], flights).items[0].raw.id
  expect(build([setup, { ...raw, id, there: free, back: free }], flights).items[0].needs).toEqual([])
})

test('Zug zur Home Base: Preis wird gefragt, außer mit Zeitkarte oder ohne Pendeln', () => {
  const train = { ...setup, mode: 'public' as const, km: 300 }
  const needs = (...e: Expense[]) => build(e, tour()).items[0].needs
  const pass = { ...emptyPass(2026), price: 6300 }
  expect(needs(train)).toEqual(['there', 'back'])
  expect(needs(train, pass)).toEqual([])
  expect(needs(train, { ...pass, from: '2026-04' })).toEqual(['there', 'back'])
  expect(needs(train, { ...pass, title: 'BahnCard 50' })).toEqual(['there', 'back'])
  expect(needs({ ...train, commute: false })).toEqual([])
})

test('Änderungen folgen dem Logbuch, lassen sich verwerfen und auslassen; eigene Fahrten gehen vor', () => {
  const flights = tour()
  const raw = build([setup], flights).items[0].raw
  const changed: Trip = { ...raw, hotel: 5000 }
  const later = [flights[0], { ...flights[1], date: '2026-03-04' }]
  expect(build([setup, changed], later).items[0].trip).toMatchObject({ to: '2026-03-04', hotel: 5000 })
  expect(build([setup, { ...changed, ownDates: true }], later).items[0].trip.to).toBe('2026-03-03')
  expect(build([setup, { ...changed, state: 'auto' }], flights).items[0]).toMatchObject({ changed: false, trip: { hotel: 0 } })
  const skipped = build([setup, { ...changed, state: 'skip' }], flights).items
  expect(skipped[0].needs).toEqual([])
  expect(yearTotal(skipped.map(i => i.trip), setup, 2026).total).toBe(0)
  const own: Trip = { ...emptyTrip(setup, '2026-03-03'), title: 'Own' }
  expect(build([setup, own], flights).items.map(i => i.raw.title)).toEqual(['Own'])
  // Ist die Tour aus dem Logbuch verschwunden, bleiben die Kosten stehen.
  expect(build([setup, changed], []).items[0].trip.hotel).toBe(5000)
})

test('Nach einer Tour geblieben: kein Rückweg und kein nächster Hinweg', () => {
  const flights = [...tour(), ...tour('2026-03-05', '2026-03-07')]
  const first = build([setup], flights).items[1].raw
  const { items } = build([setup, { ...first, stayed: true }], flights)
  expect(items.map(i => [i.trip.there.mode, i.trip.back.mode])).toEqual([['none', 'flight'], ['flight', 'none']])
  expect(items[0]).toMatchObject({ arrived: true, needs: ['back'], raw: { there: { mode: 'flight' } } })
})

test('Simulator: auswärts mit Frage nach der Verpflegung, an der Home Base ohne', () => {
  const flights = [sim('2026-06-01'), sim('2026-06-02')]
  const away = build([setup], flights).items
  expect(away.map(i => i.needs)).toEqual([['there', 'back', 'meals']])
  expect(build([{ ...setup, simAt: 'AMS' }], flights).items[0].trip.mealsAt).toBe('AMS')
  expect(build([{ ...setup, simElsewhere: false }], flights).items[0]).toMatchObject({ trip: { purpose: 'base' }, needs: ['there', 'back'] })
  const local = build([{ ...setup, commute: false, mode: 'car', km: 5, simKm: 20 }], flights).items
  expect(local.map(i => [i.trip.km, i.needs])).toEqual([[20, ['meals']], [20, ['meals']]])
})

test('Standby wird erst danach gefragt und weicht einem Flug', () => {
  const duties = ['2026-04-01', '2026-04-02', '2026-04-03', '2026-04-10'].map(standby)
  const ask = (e: Expense[], f: Flight[] = [], today?: string) => build([setup, ...e], [...duties, ...f], today).standby.map(s => [s.from, s.to])
  expect(ask([])).toEqual([['2026-04-10', '2026-04-10'], ['2026-04-01', '2026-04-03']])
  expect(ask([], [], '2026-04-03')).toEqual([['2026-04-01', '2026-04-02']])
  expect(ask([], [{ ...flight('2026-04-03', 'XAAA', 'XBBB'), draft: { registration: '', type: '' } }])).toEqual([['2026-04-10', '2026-04-10'], ['2026-04-01', '2026-04-02']])
  const answer: Trip = { ...emptyTrip(setup, '2026-04-01'), id: 'standby-2026-04-01', to: '2026-04-03', title: 'Standby', askHotel: true }
  expect(ask([answer])).toEqual([['2026-04-10', '2026-04-10']])
  expect(build([setup, answer], duties).items[0].needs).toEqual(['there', 'back', 'hotel'])
})

test('Gültig ab: frühere Touren behalten ihre Einstellung', () => {
  const later = { ...setup, id: 'settings-2', from: '2026-06-01', mode: 'car' as const, km: 100 }
  const { items } = build([setup, later], [...tour(), ...tour('2026-07-01', '2026-07-03')])
  expect(items.map(i => i.trip.there.mode)).toEqual(['car', 'flight'])
  expect(yearTotal(items.map(i => i.trip), [later, setup], 2026).travel).toBe(3800 + 380)
  expect(settingsAt([later, setup], '2025-01-01').id).toBe(setup.id)
})

test('Deutschlandticket: läuft bis zum laufenden Monat, Wechsel beendet das alte', () => {
  const create = () => emptyPass(2026)
  const [fresh] = changeTicket([], '2026-03', { price: 6300, refund: 0 }, create)
  expect(fresh).toMatchObject({ from: '2026-03', price: 6300 })
  expect(fresh.to).toBeUndefined()
  const { items } = build([setup], tour())
  const sum = (p: Pass) => yearTotal([...items.map(i => i.trip), p], setup, 2026, '2026-05').tickets
  expect(sum(fresh)).toBe(3 * 6300)
  const old: Pass = { ...fresh, id: 'old' }
  expect(changeTicket([old], '2026-06', { price: 6300, refund: 0 }, create)).toEqual([])
  expect(changeTicket([old], '2027-01', { price: 4000, refund: 0 }, create)).toMatchObject([{ id: 'old', to: '2026-12' }, { from: '2027-01', price: 4000 }])
  expect(changeTicket([old], '2026-03', null, create)).toMatchObject([{ id: 'old', deleted: true }])
  expect(changeTicket([old], '2026-03', { price: 5000, refund: 0 }, create)).toMatchObject([{ id: 'old', price: 5000 }])
  // Der übliche Preis steigt mit dem Jahr, ein eigener bleibt.
  expect(changeTicket([old], '2027-01', { price: 6680, refund: 0 }, create)).toEqual([])
  const own: Pass = { ...fresh, price: 5000 }
  const in2027 = (p: Pass) => yearTotal([...build([setup], tour('2027-01-05', '2027-01-07'), '2027-02-01').items.map(i => i.trip), p], setup, 2027, '2027-01').tickets
  expect([in2027(old), in2027(own)]).toEqual([6680, 5000])
  const next: Pass = { ...fresh, id: 'next', from: '2027-01', to: '2027-12' }
  expect(changeTicket([next], '2026-01', { price: 6300, refund: 0 }, create)).toMatchObject([{ from: '2026-01', to: '2026-12' }])
})

test('Mit Zweitwohnung wird nur nach den Tickets einer Heimfahrt je Woche gefragt', () => {
  const room = { ...emptyRoom('2026-03'), household: true }
  const flights = [...tour('2026-03-02', '2026-03-03'), ...tour('2026-03-05', '2026-03-06')]
  expect(build([setup, room], flights).items.map(i => [i.needs, i.extra])).toEqual([[[], 2], [['there', 'back'], 0]])
  expect(build([setup, { ...room, household: false }], flights).items.map(i => i.extra)).toEqual([0, 0])
})

const position = (date: string, dep: string, arr: string, off = '10:00', on = '12:00'): Flight =>
  flight(date, dep, arr, off, on, { kind: 'duty', dutyType: 'positioning', operation: 'SP_SE' })

test('Lücken zwischen Flügen als Crew werden gefunden und schließen sich mit jeder Positionierung', () => {
  const own = [flight('2026-02-01', 'XBBB', 'XAAA'), flight('2026-02-08', 'XDDD', 'XEEE'), flight('2026-02-12', 'XFFF', 'XDDD'), flight('2026-03-01', 'XAAA', 'XBBB')]
  const gaps = (flights: Flight[]) => gapsOf(flights, 'XAAA').map(g => [g.days[0], g.days.at(-1), g.leg.dep, g.leg.arr])
  expect(gaps(own)).toEqual([
    ['2026-02-06', '2026-02-08', 'XAAA', 'XDDD'], ['2026-02-08', '2026-02-12', 'XEEE', 'XFFF'], ['2026-02-12', '2026-02-14', 'XDDD', 'XAAA']])
  const part = [...own, position('2026-02-07', 'XAAA', 'XDDD'), position('2026-02-10', 'XEEE', 'XGGG'), position('2026-02-12', 'XDDD', 'XAAA', '20:00', '21:00')]
  expect(gaps(part)).toEqual([['2026-02-10', '2026-02-12', 'XGGG', 'XFFF']])
  expect(gaps([...part, position('2026-02-11', 'XGGG', 'XFFF')])).toEqual([])
  // Private Flüge und Jahre vor 2026 lösen nichts aus.
  expect(gaps([flight('2026-02-01', 'XBBB', 'XAAA'), flight('2026-02-03', 'XHHH', 'XHHH', '10:00', '11:00', { operation: 'SP_SE' }), flight('2026-02-08', 'XAAA', 'XBBB')])).toEqual([])
  expect(gaps([flight('2025-02-01', 'XBBB', 'XAAA'), flight('2025-02-08', 'XDDD', 'XEEE')])).toEqual([])
})

test('Positionierungen gehören zur Tour, ihre Nummer bleibt die des ersten eigenen Flugs', () => {
  const own = [flight('2026-02-08', 'XDDD', 'XEEE'), flight('2026-02-12', 'XEEE', 'XDDD')]
  const id = `tour-${own[0].id}`
  const show = (flights: Flight[]) => toursOf(flights, 'XAAA', code).map(t => [t.id, t.from, t.to, t.title, t.purpose])
  expect(show(own)).toEqual([[id, '2026-02-08', '2026-02-12', 'DDD-EEE-DDD', 'away']])
  const back = position('2026-02-13', 'XDDD', 'XAAA')
  expect(show([...own, back])).toEqual([[id, '2026-02-08', '2026-02-13', 'DDD-EEE-DDD-AAA', 'away']])
  expect(show([position('2026-02-07', 'XAAA', 'XDDD'), ...own, back])).toEqual([[id, '2026-02-07', '2026-02-13', 'AAA-DDD-EEE-DDD-AAA', 'base']])
})
