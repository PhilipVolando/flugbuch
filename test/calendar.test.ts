import 'fake-indexeddb/auto'
import { beforeEach, expect, test, vi } from 'vitest'
import { importCalendar, readFlights } from '../src/calendar'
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
