import 'fake-indexeddb/auto'
import { beforeEach, expect, test } from 'vitest'
import { storePlan } from '../src/calendar'
import { db } from '../src/db'
import { readRoster, type Item } from '../src/roster'

const airports = { zones: [], positions: {}, iata: { AAA: 'XAAA', BBB: 'XBBB' } }

/** Erfundener Plan im Aufbau von NetLine/Crew: zwei Spalten, darunter die Crew. */
function plan(extra: [number, number, string][] = [], page = 1): Item[] {
  const lines: [number, number, string][] = [
    [30, 10, 'Individual duty plan'], [30, 20, 'Period:'], [90, 20, '30Dec26 -'], [160, 20, '02Jan27'],
    [30, 40, 'date'], [55, 40, 'H'], [85, 40, 'duty'], [126, 40, 'R dep'], [199, 40, 'arr'], [219, 40, 'AC'], [246, 40, 'info'],
    [300, 40, 'date'], [325, 40, 'H'], [354, 40, 'duty'], [395, 40, 'R dep'], [468, 40, 'arr'], [488, 40, 'AC'], [515, 40, 'info'],
    [30, 50, 'Wed30'], [73, 50, 'OFF'], [134, 50, 'AAA'], [212, 53, '[EQ 2:30]'],
    [30, 70, 'Thu31'], [62, 70, 'C/I'], [134, 70, 'AAA'], [155, 70, '2100'],
    [73, 80, 'XX'], [87, 80, '100'], [134, 80, 'AAA'], [155, 80, '2200'], [176, 80, '0105'], [199, 80, 'BBB'], [218, 80, '320'],
    [300, 50, 'Fri01'], [331, 50, 'C/O'], [446, 50, '0135'], [468, 50, 'BBB'], [515, 50, '[FT 03:05]'],
    [300, 70, 'Sat02'], [342, 70, 'RES10'], [403, 70, 'AAA'], [425, 70, '0400'], [446, 70, '1200'],
    [570, 90, 'Flight time'], [670, 90, '3:05'],
    [40, 110, 'Crew Information on Leg'], [307, 110, 'Recurrent Training'],
    [37, 120, 'date'], [71, 120, 'flight no'], [146, 120, 'dep'], [243, 120, 'arr'], [304, 120, 'expiry date'], [372, 120, 'code'],
    [40, 130, 'Thu31'], [71, 130, 'XX'], [86, 130, '100'], [146, 130, 'AAA'], [174, 130, '2200'], [210, 130, '0105'], [244, 130, 'BBB'],
    [320, 130, '28Feb27'], [372, 130, 'ABC'],
    [62, 140, 'cockpit: CP'], [109, 140, 'MUSTER, ERIKA'], [95, 150, 'FO'], [109, 150, 'BEISPIEL, MAX'],
    [62, 160, 'cabin:'], [95, 160, 'PU'], [109, 160, 'PROBE, TOM'],
    ...extra,
  ]
  return lines.map(([x, y, text]) => ({ page, x, y, text }))
}

beforeEach(() => db.flights.clear())

test('Flug, Check-in, Jahreswechsel, Dienst und Crew aus dem Dienstplan', () => {
  const r = readRoster(plan(), airports)
  expect([r.from, r.to, r.planned, r.unread]).toEqual(['2026-12-30', '2027-01-02', 185, []])
  expect(r.flights).toHaveLength(2)
  expect(r.flights[0]).toMatchObject({
    id: 'ics-2026-12-31-XX100-AAA', date: '2026-12-31', flightNumber: 'XX100', dep: 'XAAA', arr: 'XBBB', off: '22:00', on: '01:05',
    report: '21:00', scheduled: { off: '22:00', on: '01:05' }, picName: 'Erika Muster', operation: 'MP',
    crew: 'CP Erika Muster\nFO Max Beispiel\nPU Tom Probe', draft: { registration: '', type: 'A320' },
  })
  expect(r.flights[1]).toMatchObject({ kind: 'duty', dutyType: 'standby', date: '2027-01-02', off: '04:00', on: '12:00', total: 480 })
})

test('Unbekannte Zeile mit Zeiten wird gemeldet, nicht geraten', () => {
  const r = readRoster(plan([[331, 60, 'DH'], [345, 60, 'YY'], [360, 60, '7'], [403, 60, 'BBB'], [425, 60, '0900'], [446, 60, '1000'], [468, 60, 'AAA']]), airports)
  expect(r.unread).toEqual(['Fri01 DH YY 7 BBB 0900 1000 AAA'])
  expect(r.flights).toHaveLength(2)
})

test('Anderes Format wird abgelehnt', () => {
  expect(() => readRoster([{ page: 1, x: 0, y: 0, text: 'Invoice' }], airports)).toThrow('not supported')
})

test('Plan ohne Kennung und Crew überschreibt Vorhandenes nicht und legt nichts doppelt an', async () => {
  const [flight] = readRoster(plan(), airports).flights
  await storePlan([{ ...flight, draft: { registration: 'D-ABCD', type: 'A320' } }], () => false)
  await storePlan([{ ...flight, crew: '', picName: '', on: '01:10' }], () => false, true)
  const all = await db.flights.toArray()
  expect(all).toHaveLength(1)
  expect(all[0]).toMatchObject({ on: '01:10', picName: 'Erika Muster', draft: { registration: 'D-ABCD', type: 'A320' } })
})

test('Ausführlichere Namen aus dem Kalender bleiben stehen, neue Personen kommen dazu', async () => {
  const [flight] = readRoster(plan(), airports).flights
  await storePlan([{ ...flight, crew: 'CP Erika Anna Muster\nFO Kim Alt', picName: 'Erika Anna Muster' }], () => false)
  await storePlan([flight], () => false, true)
  expect((await db.flights.toArray())[0]).toMatchObject({ crew: 'CP Erika Anna Muster\nFO Max Beispiel\nPU Tom Probe', picName: 'Erika Anna Muster' })
})
