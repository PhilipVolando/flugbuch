import { db, saveFlight } from './db'
import { blockTime, emptyFlight, properName, type DutyType, type Flight } from './model'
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
export const icaoTypes: Record<string, string> = {
  319: 'A319', 320: 'A320', 321: 'A321', '32N': 'A20N', '32Q': 'A21N',
  332: 'A332', 333: 'A333', 339: 'A339', 738: 'B738', 753: 'B753', 763: 'B763',
}

const utc = (value = '') => {
  const m = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)\d\dZ$/.exec(value)
  return m && { date: `${m[1]}-${m[2]}-${m[3]}`, time: `${m[4]}:${m[5]}` }
}

/** Erkennt Standby an der Dienstplanabkürzung. RES10, STBHO, STBKO und ähnliche; alles andere gilt als Bodendienst und ist änderbar. */
export function dutyTypeOf(code: string): DutyType {
  if (!/SBY|STANDBY|^STB|^SB\d*$|^RES(?!T)/i.test(code)) return 'ground'
  return /AIRPORT|^(A|AP|APT)[_ -]?(SBY|STBY)/i.test(code) ? 'airport' : 'standby'
}

/** Check-in, Check-out, Abholung sowie freie Tage: ORT, OFF, OFF_2, V (Teilzeit), U (Urlaub). */
export const notDuty = /^(C\/I|C\/O|P\/U|ORT|(\w_)?OFF(_\d)?|V|U)$/

/** Liest Flüge und Dienste mit Uhrzeit aus dem Kalender von cube.aero. Ganztägige Termine werden ausgelassen. */
export function readFlights(ics: string, airports: Airports): Flight[] {
  if (!ics.trimStart().startsWith('BEGIN:VCALENDAR')) throw new Error('This file is not a calendar.')
  const flights: Flight[] = []
  const events = readEvents(ics)
  // Der Check-in endet genau mit dem geplanten Off-Block.
  const reports = new Map(events.filter(e => e.SUMMARY?.trim() === 'C/I').map(e => [e.DTEND, utc(e.DTSTART)]))
  for (const event of events) {
    const flight = /^([A-Z0-9]{2} ?\d{1,4}[A-Z]?) ([A-Z]{3,4})-([A-Z]{3,4})$/.exec(event.SUMMARY?.trim() ?? '')
    const start = utc(event.DTSTART)
    const end = utc(event.DTEND)
    if (!start || !end) continue
    if (!flight) {
      const code = event.SUMMARY?.trim() ?? ''
      const hours = (Date.parse(`${end.date}T${end.time}Z`) - Date.parse(`${start.date}T${start.time}Z`)) / 3_600_000
      if (!code || notDuty.test(code) || !(hours > 0 && hours < 23)) continue // 23 h: ganzer Tag bei Zeitumstellung
      const begin = reports.get(event.DTSTART) ?? start
      const id = `ics-${start.date}-${code}`
      flights.push({
        ...emptyFlight(), id: flights.some(f => f.id === id) ? `${id}-${start.time}` : id,
        kind: 'duty', dutyType: dutyTypeOf(code), flightNumber: code,
        date: begin.date, off: begin.time, on: end.time, total: blockTime(begin.time, end.time) ?? 0,
        draft: { registration: '', type: '' },
      })
      continue
    }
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
      ...(reports.get(event.DTSTART) && { report: reports.get(event.DTSTART)!.time }),
      scheduled: { off: start.time, on: end.time },
      operation: crew.some(c => c.position === 'CP') && crew.some(c => /^S?FO$/.test(c.position)) ? 'MP' : 'SP_SE',
      picName: crew.find(c => c.position === 'CP')?.name ?? '',
      crew: crew.map(c => `${c.position} ${c.name}`).join('\n'),
      draft: { registration: plane?.[1].replace(/^D([A-Z]{4})$/, 'D-$1') ?? '', type: icaoTypes[plane?.[2] ?? ''] ?? '' },
    })
  }
  return flights
}

const startOf = (f: Flight) => Date.parse(`${f.date}T${f.off}Z`)
/** Eine erst später eingetragene Kennung ist kein Wechsel des Flugzeugs. */
const changed = (a = '', b = '') => a !== '' && b !== '' && a !== b

/** Der Plan kürzt zweite Vornamen weg. Steht dieselbe Person schon ausführlicher da, bleibt diese Schreibweise. */
const fuller = (line: string, known: string[]) =>
  known.find(k => k.startsWith(line.slice(0, line.lastIndexOf(' ') + 1)) && k.endsWith(line.slice(line.lastIndexOf(' ')))) ?? line

/** Planzeiten gelten ab dem ersten Import, bis der Flug entfällt oder Ziel oder Flugzeug wechseln. Flugnummer und Abflugort stecken in der ID. */
const keepsSchedule = (old: Flight | undefined, next: Flight) => !!old?.scheduled && !old.draft?.gone && old.arr === next.arr &&
  !changed(old.draft?.registration, next.draft?.registration) && !changed(old.draft?.type, next.draft?.type)

/** Legt Entwürfe an oder aktualisiert sie, Planzeiten bleiben dabei stehen. Gelöschte Flüge bleiben unverändert, bestätigte erhalten nur einen fehlenden Check-in. */
export async function importCalendar(ics: string) {
  const flights = readFlights(ics, await loadAirports())
  const lastDay = readEvents(ics).map(e => utc(e.DTSTART)?.date ?? '').sort().at(-1) ?? ''
  return { found: flights.length, saved: await storePlan(flights, e => e.date <= lastDay) }
}

/**
 * Übernimmt einen gelesenen Plan. `covers` nennt die Einträge, die darin stehen müssten: Fehlen sie, wurden sie umgeplant.
 * `partial`: Die Quelle nennt Kennung und Crew nicht immer. Was dazu schon da ist, bleibt dann stehen.
 */
export async function storePlan(flights: Flight[], covers: (f: Flight) => boolean, partial = false): Promise<number> {
  const same = (a: Flight, b: Flight) => 
    a.id === b.id || (a.date === b.date && a.dep === b.dep && a.flightNumber === b.flightNumber)
  const digits = (f: Flight) => f.flightNumber.replace(/\D/g, '') // „100“ und „XX100“
  return db.transaction('rw', db.flights, async () => {
    const existing = await db.flights.toArray()
    // Verschiebt sich ein Flug über Mitternacht, ändert sich das Datum in der ID. Er bleibt derselbe Eintrag.
    const ids = new Set(flights.map(f => f.id))
    for (const f of flights) {
      if (f.kind !== 'flight' || existing.some(e => e.id === f.id)) continue
      const moved = existing.find(e => e.kind === 'flight' && e.id.startsWith('ics-') && !ids.has(e.id) && !e.draft?.gone &&
        e.dep === f.dep && digits(e) === digits(f) && Math.abs(startOf(e) - startOf(f)) < 12 * 3_600_000)
      if (moved) f.id = moved.id
    }
    let saved = 0
    for (const next of flights) {
      // Angaben zum Dienst stammen nicht aus dem Kalender und bleiben erhalten.
      const old = existing.find(e => e.id === next.id)
      const f = {
        ...next,
        ...(keepsSchedule(old, next) && { scheduled: old!.scheduled }),
        ...(old?.ftl && { ftl: old.ftl }),
        ...(partial && old?.draft && next.draft && !next.draft.registration && !changed(old.draft.type, next.draft.type) && { draft: { ...next.draft, registration: old.draft.registration } }),
        ...(partial && old && (next.crew
          ? { crew: next.crew.split('\n').map(line => fuller(line, old.crew.split('\n'))).join('\n'), picName: fuller(next.picName, [old.picName]) }
          : { crew: old.crew, picName: old.picName, operation: old.operation })),
      }
      // Bestätigten Flügen fehlt oft nur der Check-in, etwa nach dem Import eines alten Flugbuchs.
      const confirmed = existing.find(e => !e.draft && !e.deleted && e.kind === 'flight' && f.kind === 'flight' &&
        (same(e, f) || (e.date === f.date && e.dep === f.dep && digits(e) === digits(f))))
      if (confirmed) {
        if (f.report && !confirmed.report) { await saveFlight({ ...confirmed, report: f.report }); saved++ }
        continue
      }
      if (existing.some(e => same(e, f) && (e.deleted || !e.draft))) continue
      if (old && JSON.stringify({ ...old, updatedAt: '' }) === JSON.stringify(f)) continue
      await saveFlight(f)
      saved++
    }
    // Künftige Entwürfe, die im Zeitraum des Kalenders nicht mehr vorkommen, wurden umgeplant.
    const now = new Date().toISOString().slice(0, 16)
    for (const e of existing) {
      if (!e.draft || e.draft.gone || e.deleted || !e.id.startsWith('ics-')) continue
      if (`${e.date}T${e.off}` <= now || !covers(e) || flights.some(f => f.id === e.id)) continue
      await saveFlight({ ...e, draft: { ...e.draft, gone: true } })
      saved++
    }
    return saved
  })
}
