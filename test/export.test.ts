import { expect, test } from 'vitest'
import { addUp, formats, logbookPdf, logbookRows, rowsPerPage, type FormatKey } from '../src/exportPdf'
import { emptyFlight, type Aircraft, type Category, type Flight } from '../src/model'
import { grayPng } from '../src/grayPng'
import { textWidth, winAnsi, wrap } from '../src/pdf'

const flight = (id: string, extra: Partial<Flight> = {}): Flight => ({
  ...emptyFlight(), id, date: '2026-03-05', dep: 'XAAA', off: '08:00', arr: 'XBBB', on: '09:30', aircraftId: 'DEABC',
  total: 90, copilot: 90, operation: 'MP', picName: 'Erika Muster', landingsDay: 1, ...extra,
})
const planes = [{ id: 'DEABC', updatedAt: '', registration: 'D-EABC', manufacturer: 'Cessna', type: '172', icaoType: 'C172' }] as Aircraft[]

test('Reihenfolge, Summen und ausgelassene Einträge', () => {
  const rows = logbookRows([
    flight('b', { date: '2026-03-06', operation: 'SP_SE', copilot: 0, pic: 90, picName: 'Max Beispiel' }), flight('a'),
    flight('c', { kind: 'fstd', total: 240 }), flight('d', { kind: 'duty' }),
    flight('e', { draft: { registration: '', type: '' } }), flight('f', { deleted: true }),
  ], planes, 'max beispiel')
  expect(rows.map(r => (r.flight ?? r.fstd)!.id)).toEqual(['a', 'c', 'b'])
  expect(rows[2].pic).toBe('SELF')
  expect(addUp(rows, { total: 10 })).toMatchObject({ total: 190, mp: 90, se: 90, copilot: 90, pic: 90, fstd: 240, landingsDay: 2 })
})

test('PDF mit gültigem Aufbau und einer Seite je 22 Einträge', () => {
  const file = logbookPdf(Array.from({ length: rowsPerPage + 1 }, (_, i) => flight(String(i), { remarks: 'Prüfung (ä)' })), planes, { name: 'Jörg' }, '2026-04-01')
  expect(file.match(/\/Type \/Page /g)).toHaveLength(3)
  expect(/^[\n -~]*$/.test(file)).toBe(true)
  const start = Number(/startxref\n(\d+)/.exec(file)![1])
  expect(file.slice(start, start + 4)).toBe('xref')
  for (const [i, m] of [...file.matchAll(/(\d{10}) 00000 n/g)].entries()) expect(file.slice(Number(m[1])).startsWith(`${i + 1} 0 obj`)).toBe(true)
  expect(file).toContain('(34:30)') // 23 Flüge zu 1:30
  expect(() => logbookPdf([], [], { name: '' }, '2026-04-01')).toThrow()
})

// 2 × 1 Pixel in Graustufen
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAAAAADRSSBWAAAAC0lEQVR42mNg+A8AAQIBANnYXqMAAAAASUVORK5CYII='

test('PICUS steht getrennt, die Unterschrift beim Flug', () => {
  const entries = [flight('a', { remarks: 'PICUS' }), flight('b')]
  expect(addUp(logbookRows(entries, planes))).toMatchObject({ picus: 90, copilot: 90 })
  const file = logbookPdf(entries, planes, { name: '' }, '2026-04-01', [{ id: 'a', updatedAt: '', png }, { id: 'x', updatedAt: '', png }])
  expect(file.match(/\/Subtype \/Image/g)).toHaveLength(1)
  expect(file).toContain('/Width 2 /Height 1')
})

test('Eigene Unterschriften haben ein Format, das im PDF funktioniert', async () => {
  const own = await grayPng(new Uint8Array([0, 255, 128, 255, 0, 17]), 3, 2)
  const file = logbookPdf([flight('a')], planes, { name: '' }, '2026-04-01', [{ id: 'a', updatedAt: '', png: own }])
  expect(file).toContain('/Width 3 /Height 2 /ColorSpace /DeviceGray /BitsPerComponent 4')
  expect(logbookPdf([flight('a')], planes, { name: '' }, '2026-04-01', [{ id: 'a', updatedAt: '', png: '', deleted: true }])).not.toContain('/Subtype /Image')
})

test('Umbruch und Zeichensatz', () => {
  expect(winAnsi('Łukasz Şahin ß')).toBe('Lukasz Sahin ß')
  const lines = wrap('one two three four five six', 30, 6, 2)
  expect(lines).toHaveLength(2)
  expect(lines[1].endsWith('…')).toBe(true)
  expect(lines.every(l => textWidth(l, 6) <= 30)).toBe(true)
})

test('Logbuch-Arten: je Kategorie ein eigenes Logbuch, kein Eintrag doppelt', () => {
  const fleet = [...planes,
    { id: 'D1234', updatedAt: '', registration: 'D-1234', manufacturer: 'Schleicher', type: 'ASK 21', icaoType: 'AS21', category: 'sailplane' },
    { id: 'DKABC', updatedAt: '', registration: 'D-KABC', manufacturer: 'Scheibe', type: 'SF 25', icaoType: 'SF25', category: 'tmg' }] as Aircraft[]
  const entries = [
    flight('a', { picus: 30 }),
    flight('b', { aircraftId: 'D1234', launch: 'W', total: 20, copilot: 0, pic: 20, solo: 20 }),
    flight('c', { aircraftId: 'DKABC', operation: 'SP_SE', total: 45, copilot: 0, pic: 45 }),
    flight('s', { kind: 'fstd', total: 240, instrumentSimulated: 50 }),
  ]
  const file = (key: FormatKey, category: Category = 'aeroplane', list = entries) => logbookPdf(list, fleet, { name: 'Max', licenceNumber: 'DE.FCL.1', address: 'Weg 1\n12345 Ort' }, '2026-04-01', [], key, category)
  const marks = { aeroplane: '(D-EABC)', tmg: '(D-KABC)', sailplane: '(D-1234)' }
  for (const key of Object.keys(formats) as FormatKey[])
    for (const category of Object.keys(marks) as Category[])
      for (const [other, mark] of Object.entries(marks)) expect(file(key, category).includes(mark)).toBe(other === category)
  expect(file('easa')).toContain('(4:00)')
  expect(file('easa', 'tmg')).not.toContain('(4:00)')
  expect(file('easa', 'sailplane')).toContain('(W)')
  expect(file('easa')).toContain('(Weg 1, 12345 Ort)')
  expect(file('ie', 'aeroplane', [entries[0]])).toContain('(PICUS, PIC Erika')
  expect(file('ie', 'aeroplane', [entries[0]])).not.toContain('(PICUS)')
  expect(file('ie')).toContain('(0:30)') // PICUS in der Spalte PIC
  expect(file('faa')).toContain('(0:50)')
  expect(file('faa')).toContain('(03/05/26)')
  expect(() => file('easa', 'sailplane', [entries[0]])).toThrow('Sailplanes')
})
