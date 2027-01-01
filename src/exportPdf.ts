import { formatMinutes, picusTime, showDate, variantName, type Aircraft, type Category, type Flight, type Signature } from './model'
import { Pdf, wrap } from './pdf'

/*
 * Flugbuch als PDF, je Seite mit den Summen „this page“, „previous pages“ und „total time“ sowie der
 * Bestätigung mit Unterschrift. Grundlage ist das Muster in AMC1 FCL.050 für Flugzeuge (Spalten 1 bis 12),
 * die anderen Arten weichen in Spalten, Aufteilung oder Deckblatt davon ab (siehe `formats`).
 */
const PAGE = { width: 842, height: 595 } // A4 quer
const LEFT = 20
const TOP = 34
const ROW = 18
export const rowsPerPage = 22
const SIZE = 6.3

type Sum = 'se' | 'me' | 'mp' | 'total' | 'landingsDay' | 'landingsNight' | 'night' | 'ifr' | 'pic' | 'picus' | 'copilot' | 'dual' | 'instructor' | 'fstd' | 'solo' | 'day' | 'sic' | 'actual' | 'simulated'
interface Column { group: string; title: string; width: number; sum?: Sum; plus?: Sum; left?: boolean; value: (r: Row) => string }
const widthOf = (columns: Column[]) => columns.reduce((sum, c) => sum + c.width, 0)
const SIGNATURE = 40 // Breite für die Unterschrift in der Spalte „Remarks“
interface Row { flight?: Flight; fstd?: Flight; plane?: Aircraft; sums: Partial<Record<Sum, number>>; pic: string }
const categoryOfRow = (r: Row): Category => r.plane?.category ?? 'aeroplane'

const day = (iso: string) => `${iso.slice(8)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`
const time = (minutes: number | undefined) => minutes ? formatMinutes(minutes) : ''
const summed = (group: string, title: string, width: number, sum: Sum): Column =>
  ({ group, title, width, sum, value: r => sum.startsWith('landings') ? String(r.sums[sum] || '') : time(r.sums[sum]) })

const easaColumns: Column[] = [
  { group: '1|Date', title: 'dd/mm/yy', width: 33, value: r => r.flight ? day(r.flight.date) : '' },
  { group: '2|Departure', title: 'Place', width: 24, value: r => r.flight?.dep ?? '' },
  { group: '2|Departure', title: 'Time', width: 22, value: r => r.flight?.off ?? '' },
  { group: '3|Arrival', title: 'Place', width: 24, value: r => r.flight?.arr ?? '' },
  { group: '3|Arrival', title: 'Time', width: 22, value: r => r.flight?.on ?? '' },
  { group: '4|Aircraft', title: 'Make, model, variant', width: 40, left: true,
    value: r => r.flight && r.plane ? [r.plane.manufacturer, variantName(r.plane.type)].filter(Boolean).join(' ') || r.plane.icaoType : '' },
  { group: '4|Aircraft', title: 'Registration', width: 33, value: r => r.flight ? r.plane?.registration ?? r.flight.aircraftId : '' },
  summed('5|Single-pilot time', 'SE', 26, 'se'), summed('5|Single-pilot time', 'ME', 26, 'me'),
  summed('|Multi-pilot', 'time', 32, 'mp'),
  summed('6|Total time', 'of flight', 32, 'total'),
  { group: '7|Name(s) of PIC', title: '', width: 60, left: true, value: r => r.pic },
  summed('8|Landings', 'Day', 17, 'landingsDay'), summed('8|Landings', 'Night', 19, 'landingsNight'),
  summed('9|Operational condition time', 'Night', 30, 'night'), summed('9|Operational condition time', 'IFR', 30, 'ifr'),
  summed('10|Pilot function time', 'PIC', 28, 'pic'), summed('10|Pilot function time', 'PICUS', 28, 'picus'), summed('10|Pilot function time', 'Co-pilot', 30, 'copilot'),
  summed('10|Pilot function time', 'Dual', 28, 'dual'), summed('10|Pilot function time', 'Instructor', 30, 'instructor'),
  { group: '11|FSTD session', title: 'Date', width: 34, value: r => r.fstd ? day(r.fstd.date) : '' },
  { group: '11|FSTD session', title: 'Type, qual. no.', width: 40,
    value: r => r.fstd ? [r.plane?.icaoType, r.plane?.registration ?? r.fstd.aircraftId].filter(Boolean).join(' ') : '' },
  summed('11|FSTD session', 'Total', 28, 'fstd'),
  { group: '12|Remarks and endorsements', title: '', width: 88, left: true, value: r => (r.flight ?? r.fstd)!.remarks.replace(/\s*\n\s*/g, '; ') },
]

/** Irland: PICUS zählt in der Spalte PIC und wird in den Bemerkungen bestätigt (IAA PLAM, Abschnitt 4.2). */
const irishColumns: Column[] = easaColumns.filter(c => c.sum !== 'picus').map(c =>
  c.sum === 'pic' ? { ...c, plus: 'picus' as const, value: r => time((r.sums.pic ?? 0) + (r.sums.picus ?? 0)) }
    : c.group.startsWith('12|') ? { ...c, width: c.width + 28, value: r => [r.sums.picus && !/\bpicus\b/i.test(c.value(r)) ? `PICUS, PIC ${r.pic}.` : '', c.value(r)].filter(Boolean).join(' ') }
      : c)

const dateColumn = (title: string, width: number, show: (iso: string) => string): Column =>
  ({ group: '|Date', title, width, value: r => show((r.flight ?? r.fstd)!.date) })
const makeAndModel = (r: Row) => r.flight && r.plane ? [r.plane.manufacturer, variantName(r.plane.type)].filter(Boolean).join(' ') || r.plane.icaoType : ''
const registration = (r: Row) => r.flight ? r.plane?.registration ?? r.flight.aircraftId : ''
const remarksColumn = (width: number): Column =>
  ({ group: '|Remarks and endorsements', title: '', width, left: true, value: easaColumns.at(-1)!.value })

/** Angaben nach AMC1 SFCL.050 (a). Ein festes Muster gibt es dort nicht. */
const sailplaneColumns: Column[] = [
  dateColumn('dd/mm/yy', 44, day),
  { group: '|Departure', title: 'Place', width: 50, value: r => r.flight?.dep ?? '' },
  { group: '|Departure', title: 'Time', width: 34, value: r => r.flight?.off ?? '' },
  { group: '|Arrival', title: 'Place', width: 50, value: r => r.flight?.arr ?? '' },
  { group: '|Arrival', title: 'Time', width: 34, value: r => r.flight?.on ?? '' },
  { group: '|Sailplane or TMG', title: 'Type, model', width: 70, left: true, value: makeAndModel },
  { group: '|Sailplane or TMG', title: 'Registration', width: 50, value: registration },
  { group: '|Launch', title: 'W F A E G', width: 36, value: r => r.flight?.launch ?? '' },
  { group: '|Name(s) of PIC', title: '', width: 82, left: true, value: r => r.pic },
  summed('|Total time', 'of flight', 40, 'total'),
  summed('|Landings', 'Day', 32, 'landingsDay'), summed('|Landings', 'Night', 32, 'landingsNight'),
  summed('|Night', '', 34, 'night'),
  summed('|Pilot function time', 'PIC', 36, 'pic'), summed('|Pilot function time', 'Dual', 36, 'dual'), summed('|Pilot function time', 'Instructor', 40, 'instructor'),
  remarksColumn(104),
]

/** Angaben nach 14 CFR 61.51 (b). */
const faaCategory = (r: Row) => !r.flight ? '' : categoryOfRow(r) !== 'aeroplane' ? 'Glider'
  : ({ SP_SE: 'Airplane SE', SP_ME: 'Airplane ME', MP: 'Airplane' } as const)[r.flight.operation]
const faaColumns: Column[] = [
  dateColumn('mm/dd/yy', 40, iso => `${iso.slice(5, 7)}/${iso.slice(8)}/${iso.slice(2, 4)}`),
  { group: '|Route', title: 'From', width: 30, value: r => r.flight?.dep ?? '' },
  { group: '|Route', title: 'To', width: 30, value: r => r.flight?.arr ?? '' },
  { group: '|Aircraft', title: 'Type', width: 56, left: true, value: makeAndModel },
  { group: '|Aircraft', title: 'Ident.', width: 40, value: registration },
  { group: '|Aircraft', title: 'Category', width: 40, value: faaCategory },
  summed('|Total time', 'of flight', 32, 'total'),
  summed('|Type of pilot time', 'Solo', 28, 'solo'), summed('|Type of pilot time', 'PIC', 30, 'pic'), summed('|Type of pilot time', 'SIC', 30, 'sic'),
  summed('|Type of pilot time', 'Dual received', 32, 'dual'), summed('|Type of pilot time', 'Instructor', 32, 'instructor'),
  summed('|Conditions of flight', 'Day', 30, 'day'), summed('|Conditions of flight', 'Night', 30, 'night'),
  summed('|Conditions of flight', 'Actual instrument', 32, 'actual'), summed('|Conditions of flight', 'Simulated instrument', 36, 'simulated'),
  summed('|Landings', 'Day', 26, 'landingsDay'), summed('|Landings', 'Night', 26, 'landingsNight'),
  { group: '|FFS, FTD or ATD', title: 'Type, ident.', width: 50,
    value: r => r.fstd ? [r.plane?.icaoType, r.plane?.registration ?? r.fstd.aircraftId].filter(Boolean).join(' ') : '' },
  summed('|FFS, FTD or ATD', 'Time', 32, 'fstd'),
  remarksColumn(122),
]

interface Section { title: string; categories: Category[]; columns: Column[]; fstd?: boolean }
interface Format {
  label: string
  norm: string // steht auf dem Deckblatt
  sections: Section[] // jeder Abschnitt hat eigene Seiten und Summen
  cover?: string[] // zusätzliche Zeilen zum Ausfüllen auf dem Deckblatt
  hint: string
}
const aeroplanes = (columns = easaColumns): Section[] => [{ title: '', categories: ['aeroplane', 'tmg'], columns, fstd: true }]

export const formats = {
  easa: { label: 'EASA – aeroplane (LAPL, PPL, CPL, ATPL)', norm: 'AMC1 FCL.050', sections: aeroplanes(),
    hint: 'Aeroplanes, TMG and simulator sessions. Sailplanes are in the SPL logbook.' },
  spl: { label: 'EASA – sailplane (SPL)', norm: 'AMC1 SFCL.050', hint: 'Sailplanes, and TMG on separate pages. Put aerobatic or cloud flying in the remarks.',
    sections: [{ title: 'Sailplanes', categories: ['sailplane'], columns: sailplaneColumns }, { title: 'TMG', categories: ['tmg'], columns: sailplaneColumns }] },
  nfl: { label: 'Germany (NfL 2021-2-602, LBA)', norm: 'NfL 2021-2-602, AMC1 FCL.050 and AMC1 SFCL.050',
    hint: 'All flights, with separate pages and totals for aeroplanes, TMG and sailplanes.',
    sections: [{ title: 'Aeroplanes', categories: ['aeroplane'], columns: easaColumns, fstd: true },
      { title: 'TMG', categories: ['tmg'], columns: easaColumns }, { title: 'Sailplanes', categories: ['sailplane'], columns: sailplaneColumns }] },
  uk: { label: 'United Kingdom (UK CAA)', norm: 'UK CAA, AMC1 FCL.050', sections: aeroplanes(),
    cover: ['CAA reference number', 'Date', 'Signature'], hint: 'Fill in and sign the cover by hand, or sign the file electronically.' },
  ch: { label: 'Switzerland (FOCA/BAZL)', norm: 'FOCA, AMC1 FCL.050', sections: aeroplanes(),
    cover: ['Hours confirmed by', 'Date, stamp, signature'], hint: 'Sign every page. An approved body such as an ATO or examiner confirms the hours on the cover.' },
  ie: { label: 'Ireland (IAA)', norm: 'IAA, AMC1 FCL.050', sections: aeroplanes(irishColumns),
    hint: 'PICUS counts as PIC. Each PICUS flight needs the signature of the PIC and their licence number in the remarks.' },
  faa: { label: 'USA (FAA)', norm: '14 CFR 61.51', sections: [{ title: '', categories: ['aeroplane', 'tmg', 'sailplane'], columns: faaColumns, fstd: true }],
    hint: 'PIC is your EASA PIC time, SIC your co-pilot time including PICUS. Check both against 14 CFR 61.51 (e) and (f). Solo and instrument time are printed only where you entered them (More > Defaults > FAA).' },
} satisfies Record<string, Format>
export type FormatKey = keyof typeof formats

/** Bestätigte Flüge und Simulatorsitzungen, älteste zuerst. */
export function logbookRows(entries: Flight[], aircraft: Aircraft[], ownName = ''): Row[] {
  const planes = new Map(aircraft.map(a => [a.id, a]))
  const own = ownName.trim().toLowerCase()
  return entries
    .filter(f => !f.deleted && !f.draft && f.kind !== 'duty')
    .sort((a, b) => (a.date + a.off).localeCompare(b.date + b.off))
    .map(f => {
      const plane = planes.get(f.aircraftId)
      if (f.kind === 'fstd') return { fstd: f, plane, pic: '', sums: { fstd: f.total, simulated: f.instrumentSimulated } }
      const picus = picusTime(f)
      const { total, landingsDay, landingsNight, night, ifr, pic, dual, instructor } = f
      return {
        flight: f, plane,
        pic: own && f.picName.trim().toLowerCase() === own ? 'SELF' : f.picName,
        sums: {
          [({ SP_SE: 'se', SP_ME: 'me', MP: 'mp' } as const)[f.operation]]: total,
          total, landingsDay, landingsNight, night, ifr, pic, picus, copilot: f.copilot - picus, dual, instructor,
          day: total - night, sic: f.copilot, solo: f.solo, actual: f.instrumentActual, simulated: f.instrumentSimulated,
        },
      }
    })
}

type Totals = Partial<Record<Sum, number>>
export function addUp(rows: Row[], start: Totals = {}): Totals {
  const result = { ...start }
  for (const r of rows)
    for (const [key, value] of Object.entries(r.sums) as [Sum, number | undefined][]) result[key] = (result[key] ?? 0) + (value ?? 0)
  return result
}

export interface Holder { name: string; licenceNumber?: string; address?: string }

function cover(pdf: Pdf, holder: Holder, format: Format, rows: Row[], printed: string) {
  pdf.addPage()
  pdf.text('PILOT LOGBOOK', PAGE.width / 2, 110, 30, { bold: true, align: 'center' })
  pdf.text(format.norm, PAGE.width / 2, 134, 11, { align: 'center' })
  const [first = '', second = ''] = wrap((holder.address ?? '').replace(/\s*\n\s*/g, ', '), 290, 12 * 1.06, 2)
  const fields = [['Holder’s name', holder.name], ['Holder’s licence number', holder.licenceNumber ?? ''], ['Holder’s address', first], ['', second],
    ...(format.cover ?? []).map(label => [label, ''])]
  fields.forEach(([label, value], i) => {
    const y = 190 + i * 38
    pdf.text(label, 190, y, 12)
    pdf.text(value, 350, y, 12, { bold: true })
    pdf.line(350, y + 5, 650, y + 5)
  })
  const dates = rows.map(r => (r.flight ?? r.fstd)!.date).sort()
  pdf.text(`Entries from ${showDate(dates[0])} to ${showDate(dates.at(-1)!)}. All times in UTC. Printed on ${showDate(printed)}.`,
    PAGE.width / 2, 490, 10, { align: 'center' })
}

function cell(pdf: Pdf, text: string, x: number, y: number, c: Column, height: number, bold = false) {
  const lines = wrap(text, c.width - 3, bold ? SIZE * 1.06 : SIZE, 2)
  const first = y + height / 2 + SIZE * 0.35 - ((lines.length - 1) * SIZE * 1.1) / 2
  lines.forEach((line, i) => pdf.text(line, c.left ? x + 2 : x + c.width / 2, first + i * SIZE * 1.1, SIZE,
    { bold, align: c.left ? 'left' : 'center' }))
}

function head(pdf: Pdf, columns: Column[]) {
  pdf.shade(LEFT, TOP, widthOf(columns), 44)
  let x = LEFT
  for (let i = 0; i < columns.length;) {
    const { group } = columns[i]
    const members = columns.slice(i).filter((c, j) => c.group === group && columns.slice(i, i + j).every(b => b.group === group))
    const width = members.reduce((sum, c) => sum + c.width, 0)
    const [number, title] = group.split('|')
    pdf.text(number, x + width / 2, TOP + 8, 6, { bold: true, align: 'center' })
    wrap(title, width - 3, 6.4, 2).forEach((line, k) => pdf.text(line, x + width / 2, TOP + 16 + k * 7, 6, { bold: true, align: 'center' }))
    let at = x
    for (const c of members) {
      wrap(c.title, c.width - 2, 5.4, 2).forEach((line, k) => pdf.text(line, at + c.width / 2, TOP + 33 + k * 6, 5.4, { align: 'center' }))
      if (at > x) pdf.line(at, TOP + 26, at, TOP + 44)
      at += c.width
    }
    if (title && members.some(c => c.title)) pdf.line(x, TOP + 26, x + width, TOP + 26)
    x += width
    i += members.length
  }
}

export function logbookPdf(entries: Flight[], aircraft: Aircraft[], holder: Holder, printed: string, signatures: Signature[] = [], key: FormatKey = 'easa'): string {
  const format: Format = formats[key]
  const signed = new Map(signatures.filter(s => !s.deleted).map(s => [s.id, s.png]))
  const rows = logbookRows(entries, aircraft, holder.name)
  const sections = format.sections
    .map(s => ({ ...s, rows: rows.filter(r => r.fstd ? s.fstd : s.categories.includes(categoryOfRow(r))) }))
    .filter(s => s.rows.length)
  if (!sections.length) throw new Error(rows.length ? 'There are no confirmed entries for this type of logbook.' : 'There are no confirmed entries to export yet.')
  const pdf = new Pdf(PAGE.width, PAGE.height)
  cover(pdf, holder, format, sections.flatMap(s => s.rows), printed)
  const pages = sections.reduce((sum, s) => sum + Math.ceil(s.rows.length / rowsPerPage), 0)
  let first = 1
  for (const s of sections) {
    const title = ['Pilot logbook', s.title, holder.name].filter(Boolean).join(' – ')
    sectionPages(pdf, s.rows, s.columns, signed, title, first, pages)
    first += Math.ceil(s.rows.length / rowsPerPage)
  }
  return pdf.build('Pilot logbook')
}

function sectionPages(pdf: Pdf, rows: Row[], columns: Column[], signed: Map<string, string>, title: string, firstPage: number, allPages: number) {
  const WIDTH = widthOf(columns)
  const pages = Math.ceil(rows.length / rowsPerPage)
  const body = TOP + 44
  const foot = body + rowsPerPage * ROW
  const bottom = foot + 3 * ROW
  // Die Summen beginnen bei der ersten Spalte mit Summe, die Unterschrift steht unter den Bemerkungen.
  const label = widthOf(columns.slice(0, columns.findIndex(c => c.sum)))
  const remarks = LEFT + WIDTH - columns.at(-1)!.width
  let before: Totals = {}
  for (let page = 0; page < pages; page++) {
    const part = rows.slice(page * rowsPerPage, (page + 1) * rowsPerPage)
    const here = addUp(part)
    const after = addUp(part, before)
    pdf.addPage()
    pdf.text(title, LEFT, 24, 9, { bold: true })
    pdf.text(`Page ${firstPage + page} of ${allPages}`, LEFT + WIDTH, 24, 8, { align: 'right' })
    head(pdf, columns)
    pdf.shade(LEFT, foot, WIDTH - columns.at(-1)!.width, 3 * ROW)

    part.forEach((row, i) => {
      let x = LEFT
      const png = signed.get((row.flight ?? row.fstd)!.id)
      for (const c of columns) {
        const last = c === columns.at(-1)
        cell(pdf, c.value(row), x, body + i * ROW, last && png ? { ...c, width: c.width - SIGNATURE } : c, ROW)
        if (last && png) pdf.image(png, x + c.width - SIGNATURE, body + i * ROW + 0.8, SIGNATURE - 1, ROW - 1.6)
        x += c.width
      }
    })
    ;([['Total this page', here], ['Total from previous pages', before], ['Total time', after]] as const).forEach(([name, totals], i) => {
      const y = foot + i * ROW
      pdf.text(name, LEFT + label - 4, y + 11.5, 7, { bold: true, align: 'right' })
      let x = LEFT
      for (const c of columns) {
        if (c.sum) cell(pdf, c.sum.startsWith('landings') ? String(totals[c.sum] ?? 0) : formatMinutes((totals[c.sum] ?? 0) + (c.plus ? totals[c.plus] ?? 0 : 0)), x, y, c, ROW, true)
        x += c.width
      }
    })
    wrap('I certify that the entries in this log are true.', 84, 5.6, 2).forEach((line, i) => pdf.text(line, remarks + 2, foot + 7 + i * 6, 5.6))
    pdf.line(remarks + 4, bottom - 9, remarks + 84, bottom - 9)
    pdf.text('Pilot’s signature', remarks + 44, bottom - 3, 5.4, { align: 'center' })

    for (let i = 0; i <= rowsPerPage + 3; i++) {
      const y = body + i * ROW
      pdf.line(LEFT, y, y > foot && y < bottom ? remarks : LEFT + WIDTH, y, y === body || y === foot || y === bottom ? 0.9 : 0.3)
    }
    pdf.line(LEFT, TOP, LEFT + WIDTH, TOP, 0.9)
    let x = LEFT
    columns.forEach((c, i) => {
      const edge = i === 0 || columns[i - 1].group !== c.group
      pdf.line(x, edge ? TOP : body, x, x > LEFT && x < LEFT + label - 0.1 ? foot : bottom, edge ? 0.7 : 0.3)
      x += c.width
    })
    pdf.line(x, TOP, x, bottom, 0.9)
    before = after
  }
}
