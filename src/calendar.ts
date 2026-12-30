import { db, saveFlight } from './db'
import { emptyFlight, properName, type Flight } from './model'
import { loadAirports, toIcao, type Airports } from './night'

/** Zerlegt eine .ics-Datei in Termine (RFC 5545: Folgezeilen beginnen mit Leerzeichen). */
function readEvents(ics: string): Record<string, string>[] {
  const events: Record<string, string>[] = []
  let current: Record<string, string> | null = null
  for (const line of ics.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    if (line === 'BEGIN:VEVENT') current = {}
    else if (line === 'END:VEVENT') { if (current) events.push(current); current = null }
    else if (current) {
      const match = /^([A-Z-]+)[^:]*:(.*)$/.exec(line)
      if (match) current[match[1]] = match[2]
        .replace(/\\([nN,;\\])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c))
    }
  }
  return events
}

/** Der Kalender nennt IATA-Codes, das Flugbuch führt ICAO-Codes. Andere Typen liefert die Abfrage zur Kennung. */
const icaoTypes: Record<string, string> = {
  319: 'A319', 320: 'A320', 321: 'A321', '32N': 'A20N', '32Q': 'A21N',
  332: 'A332', 333: 'A333', 339: 'A339', 738: 'B738', 753: 'B753', 763: 'B763',
}

const utc = (value = '') => {
  const m = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)\d\dZ$/.exec(value)
  return m && { date: `${m[1]}-${m[2]}-${m[3]}`, time: `${m[4]}:${m[5]}` }
}

/** Liest Flüge aus dem Kalender von cube.aero. Andere Termine werden ausgelassen. */
export function readFlights(ics: string, airports: Airports): Flight[] {
  if (!ics.trimStart().startsWith('BEGIN:VCALENDAR')) throw new Error('This file is not a calendar.')
  const flights: Flight[] = []
  const events = readEvents(ics)
  // Der Check-in endet genau mit dem geplanten Off-Block.
  const reports = new Map(events.filter(e => e.SUMMARY?.trim() === 'C/I').map(e => [e.DTEND, utc(e.DTSTART)?.time]))
  for (const event of events) {
    const flight = /^([A-Z0-9]{2} ?\d{1,4}[A-Z]?) ([A-Z]{3,4})-([A-Z]{3,4})$/.exec(event.SUMMARY?.trim() ?? '')
    const start = utc(event.DTSTART)
    const end = utc(event.DTEND)
    if (!flight || !start || !end) continue
    const lines = (event.DESCRIPTION ?? '').split('\n').map(l => l.trim())
    const plane = lines.map(l => /^([A-Z0-9-]{4,7}) \((\w{3,4})\)$/.exec(l)).find(Boolean)
    // Personalnummer und Heimatbasis werden nicht übernommen.
    const crew = lines.map(l => /^([A-Z]{2,3}) \w*\d\w* (.+?)(?: \([A-Z]{3}\))?$/.exec(l))
      .filter(m => m !== null).map(m => ({ position: m[1], name: properName(m[2]) }))
    const number = flight[1].replace(' ', '')
    flights.push({
      ...emptyFlight(),
      id: `ics-${start.date}-${number}-${flight[2]}`,
      date: start.date, flightNumber: number,
      dep: toIcao(flight[2], airports), off: start.time, arr: toIcao(flight[3], airports), on: end.time,
      ...(reports.get(event.DTSTART) && { report: reports.get(event.DTSTART) }),
      scheduled: { off: start.time, on: end.time },
      operation: crew.some(c => c.position === 'CP') && crew.some(c => c.position === 'FO') ? 'MP' : 'SP_SE',
      picName: crew.find(c => c.position === 'CP')?.name ?? '',
      crew: crew.map(c => `${c.position} ${c.name}`).join('\n'),
      draft: { registration: plane?.[1].replace(/^D([A-Z]{4})$/, 'D-$1') ?? '', type: icaoTypes[plane?.[2] ?? ''] ?? '' },
    })
  }
  return flights
}

/** Legt Entwürfe an oder aktualisiert sie. Bestätigte und gelöschte Flüge bleiben unverändert. */
export async function importCalendar(ics: string) {
  const flights = readFlights(ics, await loadAirports())
  const same = (a: Flight, b: Flight) => 
    a.id === b.id || (a.date === b.date && a.dep === b.dep && a.flightNumber === b.flightNumber)
  return db.transaction('rw', db.flights, async () => {
    const existing = await db.flights.toArray()
    let saved = 0
    for (const f of flights) {
      if (existing.some(e => same(e, f) && (e.deleted || !e.draft))) continue
      const old = existing.find(e => e.id === f.id)
      if (old && JSON.stringify({ ...old, updatedAt: '' }) === JSON.stringify(f)) continue
      await saveFlight(f)
      saved++
    }
    return { found: flights.length, saved }
  })
}
