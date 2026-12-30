import 'fake-indexeddb/auto'
import { beforeEach, expect, test, vi } from 'vitest'
import { dutyTypeOf, importCalendar, readFlights } from '../src/calendar'
import { db, deleteFlight, saveFlight } from '../src/db'
import { totals } from '../src/model'

// Aufbau wie bei cube.aero, alle Personen erfunden.
const ics = (off = '081500') => [
  'BEGIN:VCALENDAR', 'VERSION:2.0',
  'BEGIN:VEVENT', 'SUMMARY:OFF', 'DTSTART:20260301T230000Z', 'DTEND:20260302T230000Z', 'END:VEVENT',
  'BEGIN:VEVENT', 'SUMMARY:C/I', 'DTSTART:20260305T063000Z', `DTEND:20260305T${off}Z`, 'END:VEVENT',
  'BEGIN:VEVENT', 'LOCATION:AAA - BBB', 'SUMMARY:XX100 AAA-BBB',
  'DESCRIPTION:AAA ALPHA\\nBBB BRAVO I', ' NTL\\n\\nDABCD (339)\\n\\nCP 111111A MUSTER\\, ERIKA (AAA)\\nFO 222222B BEI',
  ' SPIEL\\, MAX (AAA)\\nPU 333333C TEST, ANNA MARIA (CCC)\\n\\nHotel\\nHotel Beispiel\\n+1 555 0100',
  `DTSTART:20260305T${off}Z`, 'DTEND:20260305T164000Z', 'END:VEVENT', 'END:VCALENDAR',
].join('\r\n')

const airports = { zones: [], positions: {}, iata: { AAA: 'XAAA' } }
beforeEach(async () => {
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(airports)))
  await db.flights.clear()
})

test('Flug mit Kapitän als PIC und ganzer Crew', () => {
  const [f, ...rest] = readFlights(ics(), airports)
  expect(rest).toEqual([])
  expect(f).toMatchObject({
    date: '2026-03-05', flightNumber: 'XX100', dep: 'XAAA', off: '08:15', arr: 'BBB', on: '16:40',
    operation: 'MP', picName: 'Erika Muster', report: '06:30', scheduled: { off: '08:15', on: '16:40' }, draft: { registration: 'D-ABCD', type: 'A339' },
    crew: 'CP Erika Muster\nFO Max Beispiel\nPU Anna Maria Test',
  })
  expect(() => readFlights('kein Kalender', airports)).toThrow()
})

test('Bestätigter Flug bekommt nur einen fehlenden Check-in', async () => {
  const [planned] = readFlights(ics(), airports)
  await saveFlight({ ...planned, id: 'alt', flightNumber: '100', off: '08:31', report: undefined, draft: undefined })
  expect((await importCalendar(ics())).saved).toBe(1)
  expect(await db.flights.toArray()).toMatchObject([{ id: 'alt', off: '08:31', report: '06:30' }])
  await saveFlight({ ...(await db.flights.toArray())[0], report: '06:00' })
  expect((await importCalendar(ics())).saved).toBe(0)
})

test('Erneuter Import ändert nur Entwürfe', async () => {
  expect(await importCalendar(ics())).toEqual({ found: 1, saved: 1 })
  expect(await importCalendar(ics())).toEqual({ found: 1, saved: 0 })
  expect(await importCalendar(ics('082500'))).toEqual({ found: 1, saved: 1 })
  const [draft] = await db.flights.toArray()
  expect(draft.off).toBe('08:25')
  expect(totals([{ ...draft, total: 500 }]).total).toBe(0)

  await saveFlight({ ...draft, draft: undefined, off: '08:31' })
  expect((await importCalendar(ics())).saved).toBe(0)
  expect((await db.flights.toArray())[0].off).toBe('08:31')
  await deleteFlight(draft.id)
  expect((await importCalendar(ics())).saved).toBe(0)
})

const events = (...list: [string, string, string][]) => ['BEGIN:VCALENDAR', ...list.flatMap(([name, from, to]) =>
  ['BEGIN:VEVENT', `SUMMARY:${name}`, `DTSTART:${from}00Z`, `DTEND:${to}00Z`, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n')

test('Standby und Training mit Uhrzeit werden Dienste, ganze Tage nicht', () => {
  const duties = readFlights(events(
    ['SBY', '20990302T0500', '20990302T1300'], ['ORT', '20990302T2300', '20990303T2300'],
    ['C/I', '20990304T0700', '20990304T0800'], ['SIM', '20990304T0800', '20990304T1200'], ['P/U', '20990305T0700', '20990305T0800'],
    ...['ORT', 'OFF', 'OFF_2', 'V', 'U'].map((code): [string, string, string] => [code, '20990306T0800', '20990306T1600']),
  ), airports)
  expect(duties.map(d => [d.kind, d.dutyType, d.date, d.off, d.on])).toEqual([
    ['duty', 'standby', '2099-03-02', '05:00', '13:00'], ['duty', 'ground', '2099-03-04', '07:00', '12:00'],
  ])
  expect(['SBY_1', 'HSBY', 'ASBY', 'RES', 'ORT', 'RES10', 'RES12', 'STBHO', 'STBKO', 'REST'].map(dutyTypeOf))
    .toEqual(['standby', 'standby', 'airport', 'standby', 'ground', 'standby', 'standby', 'standby', 'standby', 'ground'])
})

test('Umgeplante Dienste verschwinden und können zurückkommen', async () => {
  const last = ['OFF', '20990310T2300', '20990311T2300'] as [string, string, string]
  const sby = ['SBY', '20990302T0500', '20990302T1300'] as [string, string, string]
  await importCalendar(events(sby, last))
  await importCalendar(events(last))
  expect((await db.flights.toArray())[0].draft?.gone).toBe(true)
  await importCalendar(events(sby, last))
  expect((await db.flights.toArray()).map(f => f.draft?.gone)).toEqual([undefined])
  await importCalendar(events(['OFF', '20990227T2300', '20990228T2300']))
  expect((await db.flights.toArray())[0].draft?.gone).toBeUndefined()
})
