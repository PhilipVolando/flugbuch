import { expect, test } from 'vitest'
import { buildTrips } from '../src/autoExpenses'
import { emptyTrip, noSettings, type Trip } from '../src/expenses'
import { enter, entered, readReceiptText, suggest } from '../src/receipts'

const trip = (id: string, from: string, to: string, mode: Trip['there']['mode'] = 'flight'): Trip =>
  ({ ...emptyTrip({ ...noSettings, mode }, from), id: `tour-${id}`, from, to, title: id })
const items = (...trips: Trip[]) => buildTrips(trips, [], '', c => c, '2026-12-31').items
const places = { home: ['AAA', 'Neustadt'], base: ['BBB'] }
const best = (text: string, ...trips: Trip[]) => suggest(readReceiptText(text), items(...trips), places).map(s => [s.item.raw.title, s.use])

const flight = 'Rechnung vom 02.02.2026\nIhr Flug XX 123\nPassagier: Muster\n12.03.2026 AAA 07:15 - BBB 08:20\nNettobetrag 50,36 EUR\nMwSt 19% 9,57 EUR\nGesamtbetrag 59,93 EUR'
const hotel = 'Hotel Beispiel\nAnreise: 14. März 2026\nAbreise: 15. März 2026\n1 Übernachtung Einzelzimmer\nSumme\n1.089,50 €\ndavon MwSt 7% 71,27 €'

test('Art, Datum und Gesamtbetrag aus dem Text', () => {
  expect(readReceiptText(flight)).toMatchObject({ kind: 'ticket', amount: 5993, dates: ['2026-02-02', '2026-03-12'] })
  expect(readReceiptText(hotel)).toMatchObject({ kind: 'hotel', amount: 108_950, dates: ['2026-03-14', '2026-03-15'] })
  expect(readReceiptText('MILES Mobility GmbH\nFahrt am 12.03.26 06:10\nTotal 12.40 €\nVAT 1.98 €')).toMatchObject({ kind: 'taxi', amount: 1240, dates: ['2026-03-12'] })
  expect(readReceiptText('Hotel Example\nMar 14, 2026\nTotal USD 120.00')).toMatchObject({ kind: 'hotel', amount: undefined, foreign: true, dates: ['2026-03-14'] })
  expect(readReceiptText('Textilreinigung\n3 Hemden\nBar 31.02.2026\n9,00 EUR')).toMatchObject({ kind: 'uniform', amount: 900, dates: [] })
  expect(readReceiptText('unleserlich')).toMatchObject({ kind: undefined, amount: undefined, dates: [] })
})

test('Vorschlag: Fahrt nach Reisedatum, Richtung nach Strecke, sonst nach dem Tag', () => {
  const a = trip('A', '2026-03-12', '2026-03-15'), b = trip('B', '2026-03-16', '2026-03-18'), c = trip('C', '2026-02-02', '2026-02-02', 'car')
  expect(best(flight, a, b)).toEqual([['A', 'there']])
  expect(best(flight.replace('AAA 07:15 - BBB', 'BBB 07:15 - AAA').replace('12.03.', '15.03.'), a, b)).toEqual([['A', 'back'], ['B', 'there']])
  expect(best(hotel, a, b)[0]).toEqual(['A', 'hotel'])
  expect(best('Taxi 15.03.2026 20,00 €', a)).toEqual([['A', 'taxiBack']])
  expect(best('Hinfahrt 12.03.2026 Rückfahrt 15.03.2026 Sparpreis 80,00 €', a)).toEqual([['A', 'both']])
  expect(best('Flug am 01.07.2026 80,00 €', a, b, c)).toEqual([])
  expect(best('Mitgliedsbeitrag Gewerkschaft 12.03.2026 20,00 €', a)).toEqual([])
})

test('Eintragen ändert nur die gewählte Stelle', () => {
  const t = trip('A', '2026-03-12', '2026-03-15')
  expect(enter(t, 'both', 10_001)).toMatchObject({ there: { mode: 'flight', cost: 5000, known: true }, back: { cost: 5001 } })
  expect(enter(t, 'taxiThere', 1500)).toMatchObject({ there: { mode: 'flight', cost: 0, access: { mode: 'shared', cost: 1500 } }, back: t.back })
  expect(enter(trip('A', '2026-03-12', '2026-03-15', 'car'), 'back', 900).back).toMatchObject({ mode: 'public', cost: 900 })
  expect(entered(enter({ ...t, hotel: 100 }, 'hotel', 800), 'hotel')).toBe(800)
})
