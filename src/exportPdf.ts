import { formatMinutes, isPicus, variantName, type Aircraft, type Flight, type Signature } from './model'
import { Pdf, wrap } from './pdf'

/*
 * Flugbuch nach dem Muster in AMC1 FCL.050 für Flugzeuge: Spalten 1 bis 12, je Seite die Summen
 * „this page“, „previous pages“ und „total time“ sowie die Bestätigung mit Unterschrift.
 */
const PAGE = { width: 842, height: 595 } // A4 quer
const LEFT = 20
const TOP = 34
const ROW = 18
export const rowsPerPage = 22
const SIZE = 6.3

type Sum = 'se' | 'me' | 'mp' | 'total' | 'landingsDay' | 'landingsNight' | 'night' | 'ifr' | 'pic' | 'picus' | 'copilot' | 'dual' | 'instructor' | 'fstd'
interface Column { group: string; title: string; width: number; sum?: Sum; left?: boolean; value: (r: Row) => string }
const SIGNATURE = 40 // Breite für die Unterschrift in der Spalte „Remarks“
interface Row { flight?: Flight; fstd?: Flight; plane?: Aircraft; sums: Partial<Record<Sum, number>>; pic: string }

const day = (iso: string) => `${iso.slice(8)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`
const time = (minutes: number | undefined) => minutes ? formatMinutes(minutes) : ''
const summed = (group: string, title: string, width: number, sum: Sum): Column =>
  ({ group, title, width, sum, value: r => sum.startsWith('landings') ? String(r.sums[sum] || '') : time(r.sums[sum]) })

const columns: Column[] = [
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
const WIDTH = columns.reduce((sum, c) => sum + c.width, 0)

/** Bestätigte Flüge und Simulatorsitzungen, älteste zuerst. */
export function logbookRows(entries: Flight[], aircraft: Aircraft[], ownName = ''): Row[] {
  const planes = new Map(aircraft.map(a => [a.id, a]))
  const own = ownName.trim().toLowerCase()
  return entries
    .filter(f => !f.deleted && !f.draft && f.kind !== 'duty')
    .sort((a, b) => (a.date + a.off).localeCompare(b.date + b.off))
    .map(f => {
      const plane = planes.get(f.aircraftId)
      if (f.kind === 'fstd') return { fstd: f, plane, pic: '', sums: { fstd: f.total } }
      const picus = isPicus(f) ? f.copilot : 0
      const { total, landingsDay, landingsNight, night, ifr, pic, dual, instructor } = f
      return {
        flight: f, plane,
        pic: own && f.picName.trim().toLowerCase() === own ? 'SELF' : f.picName,
        sums: {
          [({ SP_SE: 'se', SP_ME: 'me', MP: 'mp' } as const)[f.operation]]: total,
          total, landingsDay, landingsNight, night, ifr, pic, picus, copilot: f.copilot - picus, dual, instructor,
        },
      }
    })
}

type Totals = Partial<Record<Sum, number>>
export function addUp(rows: Row[], start: Totals = {}): Totals {
  const result = { ...start }
  for (const r of rows)
    for (const [key, value] of Object.entries(r.sums) as [Sum, number][]) result[key] = (result[key] ?? 0) + value
  return result
}

function cover(pdf: Pdf, ownName: string, rows: Row[], printed: string) {
  pdf.addPage()
  pdf.text('PILOT LOGBOOK', PAGE.width / 2, 130, 30, { bold: true, align: 'center' })
  const fields = [['Holder’s name', ownName], ['Holder’s licence number', ''], ['Holder’s address', ''], ['', '']]
  fields.forEach(([label, value], i) => {
    const y = 230 + i * 44
    pdf.text(label, 190, y, 12)
    pdf.text(value, 350, y, 12, { bold: true })
    pdf.line(350, y + 5, 650, y + 5)
  })
  const dates = rows.map(r => (r.flight ?? r.fstd)!.date)
  pdf.text(`Entries from ${day(dates[0])} to ${day(dates.at(-1)!)}. All times in UTC. Printed on ${day(printed)}.`,
    PAGE.width / 2, 450, 10, { align: 'center' })
}

function cell(pdf: Pdf, text: string, x: number, y: number, c: Column, height: number, bold = false) {
  const lines = wrap(text, c.width - 3, bold ? SIZE * 1.06 : SIZE, 2)
  const first = y + height / 2 + SIZE * 0.35 - ((lines.length - 1) * SIZE * 1.1) / 2
  lines.forEach((line, i) => pdf.text(line, c.left ? x + 2 : x + c.width / 2, first + i * SIZE * 1.1, SIZE,
    { bold, align: c.left ? 'left' : 'center' }))
}

function head(pdf: Pdf) {
  pdf.shade(LEFT, TOP, WIDTH, 44)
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

export function logbookPdf(entries: Flight[], aircraft: Aircraft[], ownName: string, printed: string, signatures: Signature[] = []): string {
  const signed = new Map(signatures.filter(s => !s.deleted).map(s => [s.id, s.png]))
  const rows = logbookRows(entries, aircraft, ownName)
  if (!rows.length) throw new Error('There are no confirmed entries to export yet.')
  const pdf = new Pdf(PAGE.width, PAGE.height)
  cover(pdf, ownName, rows, printed)
  const pages = Math.ceil(rows.length / rowsPerPage)
  const body = TOP + 44
  const foot = body + rowsPerPage * ROW
  const bottom = foot + 3 * ROW
  // Die Summen beginnen bei der ersten Spalte mit Summe, die Unterschrift steht unter den Bemerkungen.
  const label = columns.slice(0, columns.findIndex(c => c.sum)).reduce((sum, c) => sum + c.width, 0)
  const remarks = LEFT + WIDTH - columns.at(-1)!.width
  let before: Totals = {}
  for (let page = 0; page < pages; page++) {
    const part = rows.slice(page * rowsPerPage, (page + 1) * rowsPerPage)
    const here = addUp(part)
    const after = addUp(part, before)
    pdf.addPage()
    pdf.text(`Pilot logbook${ownName ? ` – ${ownName}` : ''}`, LEFT, 24, 9, { bold: true })
    pdf.text(`Page ${page + 1} of ${pages}`, LEFT + WIDTH, 24, 8, { align: 'right' })
    head(pdf)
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
    ;([['Total this page', here], ['Total from previous pages', before], ['Total time', after]] as const).forEach(([title, totals], i) => {
      const y = foot + i * ROW
      pdf.text(title, LEFT + label - 4, y + 11.5, 7, { bold: true, align: 'right' })
      let x = LEFT
      for (const c of columns) {
        if (c.sum) cell(pdf, c.sum.startsWith('landings') ? String(totals[c.sum] ?? 0) : formatMinutes(totals[c.sum] ?? 0), x, y, c, ROW, true)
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
  return pdf.build('Pilot logbook')
}
