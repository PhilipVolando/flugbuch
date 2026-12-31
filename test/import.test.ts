import 'fake-indexeddb/auto'
import { beforeEach, expect, test, vi } from 'vitest'
import { db, deleteFlight, saveAircraft, saveFlight } from '../src/db'
import { icaoType, previewImport, saveImport } from '../src/importLogbook'
import { emptyFlight, validate } from '../src/model'
import { recalculateNight } from '../src/nightTime'

// Aufbau wie beim Export von PilotLog, alle Flüge, Kennungen und Personen erfunden.
const airports = { zones: [], positions: { XAAA: [50, 8], XBBB: [40, 3], XCCC: [51, 9] }, iata: { AAA: 'XAAA', BBB: 'XBBB' } }
const uuid = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const record = (table: string, guid: string, meta: object) => ({ user_id: 1, table, guid, meta, platform: 3, _modified: 1 })
const flight = (guid: string, meta: object) => record('flight', guid, {
  DateUTC: '2025-03-05', DepCode: uuid(901), ArrCode: uuid(902), FlightSearch: '20250305:100AAABBB', FlightNumber: 'XX100',
  DepTimeUTC: 480, ArrTimeUTC: 600, DepTimeSCHED: 475, ArrTimeSCHED: 595, AircraftCode: 'PLANE-1',
  P1Code: 'P-1', P2Code: uuid(1), P3Code: uuid(0), P4Code: uuid(0),
  minTOTAL: 120, minCOP: 120, minPIC: 0, minPICUS: 0, minDUAL: 0, minINSTR: 0, minIFR: 110, minNIGHT: 15, minSFR: 0,
  PF: true, ToDay: 1, ToNight: 0, LdgDay: 1, LdgNight: 0, Remarks: '', Training: '', ...meta,
})
const pilotLog = (...flights: object[]) => [
  record('Aircraft', 'a1', { AircraftCode: 'plane-1', Reference: 'D-ATST', Make: 'Airbus', Model: 'A330', SubModel: '900', DeviceCode: 1, Category: 2, Power: 6 }),
  record('aircraft', 'a2', { AircraftCode: 'SIM-1', Reference: 'DE-1A-999', Make: 'Airbus', Model: 'A320', SubModel: '', DeviceCode: 2, Category: 2, Power: 6 }),
  record('Pilot', 'p1', { PilotCode: 'P-1', PilotName: 'Muster Erika' }),
  ...flights,
]
const bytes = (text: string) => new TextEncoder().encode(text)
const json = (...flights: object[]) => bytes(JSON.stringify(pilotLog(...flights)))

/** ZIP ohne Komprimierung. */
function zip(files: Record<string, string>) {
  const out: number[] = []
  const directory: number[] = []
  const le = (value: number, size: number) => Array.from({ length: size }, (_, i) => (value >> (8 * i)) & 255)
  for (const [name, text] of Object.entries(files)) {
    const [n, d] = [[...bytes(name)], [...bytes(text)]]
    const sizes = [...le(0, 4), ...le(d.length, 4), ...le(d.length, 4), ...le(n.length, 2)]
    directory.push(...le(0x02014b50, 4), ...le(20, 2), ...le(20, 2), ...le(0, 8), ...sizes, ...le(0, 12), ...le(out.length, 4), ...n)
    out.push(...le(0x04034b50, 4), ...le(20, 2), ...le(0, 8), ...sizes, ...le(0, 2), ...n, ...d)
  }
  const count = Object.keys(files).length
  return new Uint8Array([...out, ...directory, ...le(0x06054b50, 4), ...le(0, 4), ...le(count, 2), ...le(count, 2),
    ...le(directory.length, 4), ...le(out.length, 4), ...le(0, 2)])
}

beforeEach(async () => {
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(airports)))
  await Promise.all([db.flights.clear(), db.aircraft.clear(), db.defaults.clear()])
})

test('PilotLog: Flug, PICUS als Co-pilot mit Vermerk, Simulator, ZIP', async () => {
  const p = await previewImport(zip({ 'export.json': new TextDecoder().decode(json(
    flight('F-1', {}),
    flight('F-2', { DateUTC: '2025-03-06', FlightSearch: '20250306:H08:XAAABBB', minCOP: 0, minPICUS: 120 }),
    flight('F-3', { DateUTC: '2025-03-07', AircraftCode: 'SIM-1', minSFR: 0, minTOTAL: 240, FlightSearch: '20250307:T0400:SIM' }),
    flight('F-4', { DateUTC: '2025-03-08', minTOTAL: 0, minCOP: 0 }),
  )) }))
  expect(p.flights).toHaveLength(3)
  expect(p.flights[0]).toMatchObject({
    id: 'pilotlog-f-1', date: '2025-03-05', dep: 'XAAA', arr: 'XBBB', off: '08:00', on: '10:00', aircraftId: 'DATST',
    scheduled: { off: '07:55', on: '09:55' }, operation: 'MP', total: 120, copilot: 120, night: 0, nightManual: false, ifr: 110,
    pf: true, takeoffsDay: 1, takeoffsNight: 0, movementsManual: true,
    picName: 'Erika Muster', crew: 'CP Erika Muster\nFO Self', landingsDay: 1,
  })
  expect(validate(p.flights[0])).toEqual([])
  expect(p.flights[1]).toMatchObject({ dep: 'XAAA', arr: 'XBBB', pic: 0, copilot: 120, picus: 120, remarks: 'PICUS' })
  expect(p.flights[2]).toMatchObject({ kind: 'fstd', total: 240, aircraftId: 'DE1A999' })
  expect(p.skipped).toEqual(['2025-03-08 08:00 XAAA–XBBB: No flight time.'])
  expect(p.aircraft.map(a => [a.registration, a.icaoType, a.fstd])).toEqual([['D-ATST', 'A339', false], ['DE-1A-999', 'A320', true]])
})

test('Vorhandene Einträge bleiben unverändert und werden nicht doppelt angelegt', async () => {
  const own = { ...emptyFlight(), date: '2025-03-05', dep: 'XAAA', arr: 'XBBB', off: '08:05', on: '10:05', total: 120, remarks: 'eigener Eintrag' }
  await saveFlight(own)
  await saveFlight({ ...own, id: 'ics-1', date: '2025-03-06', flightNumber: 'XX100', off: '12:00', on: '14:00', draft: { registration: '', type: '' } })
  await saveAircraft({ id: 'DATST', updatedAt: '', registration: 'D-ATST', manufacturer: '', type: 'eigener Typ', icaoType: 'A339' })
  const file = json(flight('F-1', {}), flight('F-2', { DateUTC: '2025-03-06' }), flight('F-3', { DateUTC: '2025-03-07' }))
  const p = await previewImport(file)
  expect(p).toMatchObject({ found: 3, existing: 2, drafts: 1 })
  await saveImport(p)
  expect(await db.flights.count()).toBe(3)
  expect((await db.flights.get(own.id))?.remarks).toBe('eigener Eintrag')
  expect((await db.flights.get('ics-1'))?.draft).toBeTruthy()
  expect((await db.aircraft.get('DATST'))?.type).toBe('eigener Typ')

  // Auch nach Änderung oder Löschung kommt ein importierter Flug nicht zurück.
  await deleteFlight('pilotlog-f-3')
  expect((await previewImport(file)).flights).toEqual([])
})

test('Fehlende Starts werden ergänzt, sonst ändert sich nichts', async () => {
  const file = json(flight('F-1', { ToDay: 0, ToNight: 1 }))
  const { takeoffsDay: _, takeoffsNight: __, pf: ___, movementsManual: ____, ...old } = (await previewImport(file)).flights[0]
  await saveFlight({ ...old, remarks: 'eigene Notiz', landingsDay: 3 })
  const p = await previewImport(file)
  expect([p.flights.length, p.additions.length]).toEqual([0, 1])
  await saveImport(p)
  expect(await db.flights.get(old.id)).toMatchObject({ remarks: 'eigene Notiz', landingsDay: 3, pf: true, takeoffsDay: 0, takeoffsNight: 1 })
  expect((await previewImport(file)).additions).toEqual([])
})

const header = ['Date', 'From', 'To', 'Off-block', 'On-block', 'Registration', 'Type', 'Total', 'Co-pilot', 'Night', 'Name of PIC', 'Remarks']

test('CSV mit Strichpunkt, deutschem Datum und Anführungszeichen', async () => {
  const p = await previewImport(bytes('\uFEFF' + [header.join(';'),
    '05.03.2025;AAA;XBBB;23:30;01:00;D-ATST;A320;1:30;1:30;1:30;Muster, Erika;"Test; ""A"""',
    '05.03.2025;XCCC;XCCC;09:00;10:00;D-ETST;C172;1,0;;;Erika Muster;', ''].join('\r\n')))
  expect(p.flights).toHaveLength(2)
  expect(p.flights[0]).toMatchObject({
    date: '2025-03-05', dep: 'XAAA', arr: 'XBBB', off: '23:30', on: '01:00', total: 90, copilot: 90, night: 90,
    operation: 'MP', picName: 'Erika Muster', remarks: 'Test; "A"',
  })
  expect(p.warnings).toEqual(['2025-03-05 09:00 XCCC–XCCC: Function time is missing.'])
  await saveImport(p)
  await expect(previewImport(bytes('a;b\n1;2'))).rejects.toThrow('No column names recognised')
  await expect(previewImport(bytes('{"app":"flugbuch"}'))).rejects.toThrow('Import backup')
})

test('Excel mit Datum und Uhrzeit als Zahl', async () => {
  const text = (value: string) => `<c t="inlineStr"><is><t>${value}</t></is></c>`
  const number = (value: number) => `<c><v>${value}</v></c>`
  const row = [number(45721), text('AAA'), text('BBB'), number(8 / 24), number(9.5 / 24), text('D-ATST'), text('A320'),
    number(1.5 / 24), '<c r="I2" t="s"><v>0</v></c>', number(0), text('Erika Muster')].join('')
  const p = await previewImport(zip({
    'xl/workbook.xml': '<workbook><sheets><sheet name="A" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/sharedStrings.xml': '<sst><si><t>1:30</t></si></sst>',
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData><row r="1">${header.map(text).join('')}</row><row r="2">${row}</row></sheetData></worksheet>`,
  }))
  expect(p.flights).toEqual([expect.objectContaining({
    date: '2025-03-05', dep: 'XAAA', arr: 'XBBB', off: '08:00', on: '09:30', total: 90, copilot: 90, picName: 'Erika Muster',
  })])
  expect(p.skipped).toEqual([])
})

test('Flugzeugtyp als ICAO-Code', () => {
  const types = [['A330', '900'], ['A330', ''], ['A320', '214'], ['A320', '271N'], ['A321', '211'], ['PA28', 'CADET'], ['A339', ''], ['', '']]
  expect(types.map(([model, variant]) => icaoType(model, variant))).toEqual(['A339', '', 'A320', 'A20N', 'A321', 'P28A', 'A339', ''])
})

test('Übernommene Nachtzeiten werden genau einmal neu berechnet', async () => {
  const f = { ...emptyFlight(), date: '2025-12-21', dep: 'XAAA', arr: 'XAAA', off: '20:00', on: '22:00', total: 120, night: 5, nightManual: true }
  await saveFlight(f)
  await saveFlight({ ...f, id: 'unbekannt', arr: 'ZZZZ' })
  expect(await recalculateNight()).toBe(1)
  expect((await db.flights.get(f.id))?.night).toBe(120)
  expect((await db.flights.get('unbekannt'))?.night).toBe(5)
  expect(await recalculateNight()).toBe(0)
})

test('Nicht erkannte Spalten werden genannt, leere und solche mit Nullen nicht', async () => {
  const table = (head: string, row: string) => previewImport(bytes(
    `Date;From;To;Off-block;On-block;Registration${head}\n2026-03-05;XAAA;XBBB;08:00;09:30;D-ATST${row}`))
  expect((await table(';Pilot Function;Empty;Holds;', ';FO;;0:00;abc')).unread).toEqual(['Pilot Function', 'Column 10 (no name)'])
  expect((await table('', '')).unread).toEqual([])
})
