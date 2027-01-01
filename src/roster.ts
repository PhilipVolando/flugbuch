import { dutyTypeOf, icaoTypes, notDuty, storePlan } from './calendar'
import { blockTime, emptyFlight, formatMinutes, properName, type Flight } from './model'
import { loadAirports, toIcao, type Airports } from './night'

/** Textstück einer PDF-Seite, x und y wie gelesen von links oben. */
export interface Item { page: number; x: number; y: number; text: string }
export interface Roster {
  from: string
  to: string
  flights: Flight[]
  unread: string[] // Zeilen mit Zeiten, die keinem bekannten Muster entsprechen
  planned?: number // Flugzeit laut Plan in Minuten
}
interface Row { x: number; y: number; items: Item[]; text: string }

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const day = 86_400_000
const isoDate = (time: number) => new Date(time).toISOString().slice(0, 10)

function periodDate(text: string) {
  const [, d, m, y] = /^(\d\d)([A-Z][a-z]{2})(\d\d)$/.exec(text) ?? []
  return Date.UTC(2000 + Number(y), months.indexOf(m), Number(d))
}

/** Fasst Textstücke gleicher Höhe zu Zeilen zusammen. */
export function rowsOf(items: Item[]): Row[] {
  const rows: Row[] = []
  for (const item of [...items].sort((a, b) => a.y - b.y)) {
    const row = rows.at(-1)
    if (row && item.y - row.y <= 1.2) row.items.push(item)
    else rows.push({ x: 0, y: item.y, items: [item], text: '' })
  }
  for (const row of rows) {
    row.items.sort((a, b) => a.x - b.x)
    row.x = row.items[0].x
    row.text = row.items.map(i => i.text.trim()).join(' ').replace(/\s+/g, ' ')
  }
  return rows
}

/** Teilt den Bereich unter einer Kopfzeile in Spalten und liest sie nacheinander. Jede Spalte beginnt mit „date“. */
function columns(items: Item[], header: Row, until: number): Row[] {
  const starts = header.items.filter(i => /^(expiry )?date\b/.test(i.text.trim()))
  return starts.flatMap((start, n) => start.text.trim().startsWith('expiry') ? [] :
    rowsOf(items.filter(i => i.y > header.y + 1.2 && i.y < until && i.x >= start.x - 3 && i.x < (starts[n + 1]?.x ?? Infinity) - 3)))
}

const clock = (hhmm: string) => hhmm === '2400' ? '00:00' : `${hhmm.slice(0, 2)}:${hhmm.slice(2)}`
const T = '([01]\\d[0-5]\\d|2[0-3][0-5]\\d|2400)'
const flightRow = new RegExp(`^([A-Z][A-Z0-9]|[0-9][A-Z]) ?(\\d{1,4}[A-Z]?) (?:R )?([A-Z]{3}) ${T} ${T} ([A-Z]{3})(?: (\\w{3}))?$`)
const dutyRow = new RegExp(`^(\\S+) (?:R )?([A-Z]{3}) ${T} ${T}(?: [A-Z]{3})?$`)
const checkIn = new RegExp(`^C/I (?:[A-Z]{3} )?${T}`)

/** Liest den „Individual duty plan“ aus NetLine/Crew. Zeiten stehen dort in UTC. */
export function readRoster(items: Item[], airports: Airports): Roster {
  const pages = [...new Set(items.map(i => i.page))].sort((a, b) => a - b)
    .map(n => { const own = items.filter(i => i.page === n); return { items: own, rows: rowsOf(own) } })
  const lines = pages.flatMap(p => p.rows.map(r => r.text))
  const period = lines.map(l => /Period: ?(\d\d[A-Z][a-z]{2}\d\d) ?- ?(\d\d[A-Z][a-z]{2}\d\d)/.exec(l)).find(Boolean)
  if (!period || !lines.some(l => l.includes('Individual duty plan')))
    throw new Error('This roster format is not supported yet. The app can read the “Individual duty plan” from NetLine/Crew.')
  const from = periodDate(period[1])
  const to = periodDate(period[2])

  const plan: Row[] = []
  const crewRows: Row[] = []
  for (const page of pages) {
    const crewTitle = page.rows.find(r => r.text.includes('Crew Information on Leg'))
    for (const header of page.rows) {
      if (/\bdate\b.*\bduty\b.*\bdep\b/.test(header.text)) plan.push(...columns(page.items, header, crewTitle ? crewTitle.y - 1.2 : Infinity))
      else if (/\bdate flight no\b/.test(header.text)) crewRows.push(...columns(page.items, header, Infinity))
    }
  }

  const flights: Flight[] = []
  const labels = new Map<Flight, string>()
  const unread: string[] = []
  let date = from
  let label = ''
  let report: { date: number; time: string } | undefined
  for (const row of plan) {
    let text = row.text.replace(/ ?\[.*$/, '').trim() // Angaben in Klammern: Ruhe, FDP und ähnliches
    const marker = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)(\d\d)\b ?/.exec(text)
    if (marker) {
      text = text.slice(marker[0].length)
      label = marker[1] + marker[2]
      for (let next = date; next <= to; next += day) {
        const d = new Date(next)
        if (d.getUTCDate() === Number(marker[2]) && weekdays[d.getUTCDay()] === marker[1]) { date = next; break }
      }
    }
    if (text.startsWith('C/O')) { report = undefined; continue }
    const start = checkIn.exec(text)
    if (start) { report = { date, time: clock(start[1]) }; continue }
    const f = flightRow.exec(text)
    if (f) {
      const number = f[1] + f[2]
      const [off, on] = [clock(f[4]), clock(f[5])]
      const entry: Flight = {
        ...emptyFlight(), id: `ics-${isoDate(date)}-${number}-${f[3]}`, date: isoDate(date), flightNumber: number,
        dep: toIcao(f[3], airports), off, arr: toIcao(f[6], airports), on, scheduled: { off, on },
        ...(report && { report: report.time }), draft: { registration: '', type: icaoTypes[f[7] ?? ''] ?? '' },
      }
      flights.push(entry)
      labels.set(entry, `${label} ${number} ${f[3]}`)
      report = undefined
      continue
    }
    const d = dutyRow.exec(text)
    if (d && !notDuty.test(d[1])) {
      const begin = report ?? { date, time: clock(d[3]) }
      const id = `ics-${isoDate(date)}-${d[1]}`
      flights.push({
        ...emptyFlight(), id: flights.some(x => x.id === id) ? `${id}-${clock(d[3])}` : id,
        kind: 'duty', dutyType: dutyTypeOf(d[1]), flightNumber: d[1], date: isoDate(begin.date),
        off: begin.time, on: clock(d[4]), total: blockTime(begin.time, clock(d[4])) ?? 0,
        draft: { registration: '', type: '' },
      })
      report = undefined
    } else if (!d && new RegExp(`\\b${T}\\b.*\\b${T}\\b`).test(text)) unread.push(`${label} ${text}`)
  }

  // Crew je Strecke. Personen stehen mit Position und Namen unter der Zeile ihres Flugs.
  let leg: Flight | undefined
  for (const { text } of crewRows) {
    const head = /^(\w{3}\d\d) ([A-Z0-9]{2}) ?(\d{1,4}[A-Z]?) ([A-Z]{3})\b/.exec(text)
    if (head) { leg = flights.find(f => !f.crew && labels.get(f) === `${head[1]} ${head[2]}${head[3]} ${head[4]}`); continue }
    const person = /^(?:cockpit: |cabin: )?([A-Z]{2,3}) ([^,\d]+, ?[^,\d]+)$/.exec(text)
    if (!leg || !person) continue
    const name = properName(person[2])
    leg.crew = [leg.crew, `${person[1]} ${name}`].filter(Boolean).join('\n')
    if (person[1] === 'CP' && !leg.picName) leg.picName = name
    if (leg.picName && /^S?FO$/.test(person[1])) leg.operation = 'MP'
  }

  const time = lines.map(l => /\bFlight time (\d+):(\d\d)\b/.exec(l)).find(Boolean)
  return { from: isoDate(from), to: isoDate(to), flights, unread, ...(time && { planned: Number(time[1]) * 60 + Number(time[2]) }) }
}

/** Liest einen Dienstplan als PDF ein. Die Flüge werden Entwürfe wie aus dem Kalender. */
export async function importRoster(file: Blob): Promise<string> {
  const { pdfItems } = await import('./pdfText')
  const roster = readRoster(await pdfItems(await file.arrayBuffer()), await loadAirports())
  const flights = roster.flights.filter(f => f.kind === 'flight')
  const read = flights.reduce((sum, f) => sum + (blockTime(f.off, f.on) ?? 0), 0)
  // Nur ein sicher vollständig gelesener Plan darf andere Entwürfe als umgeplant kennzeichnen.
  const complete = !roster.unread.length && roster.planned === read
  const saved = await storePlan(roster.flights, e => complete && e.kind === 'flight' && e.date >= roster.from && e.date <= roster.to, true)
  return [
    `Flights and duties in roster: ${roster.flights.length}. New or changed: ${saved}.`,
    ...(roster.unread.length ? [`Please check these lines, they were not imported: ${roster.unread.join('; ')}.`] : []),
    ...(roster.planned !== undefined && roster.planned !== read
      ? [`The roster shows ${formatMinutes(roster.planned)} flight time, ${formatMinutes(read)} was read. Please compare the flights.`] : []),
  ].join('\n')
}
