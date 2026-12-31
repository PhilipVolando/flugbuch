import { blockTime, type Flight, type Track } from './model'

/** Ein Flug, wie ihn der Abruf bei FlightAware im privaten Repository ablegt. Zeiten als ISO in UTC, leer wenn unbekannt. */
export interface Actual {
  dep: string
  arr: string
  registration: string
  off: string
  on: string
  scheduledOff: string
  scheduledOn: string
  diverted: boolean
  cancelled: boolean
  track?: Pick<Track, 'source' | 'takeoff' | 'landing' | 'line'> // fehlt, solange keine Flugspur vorliegt
}
export interface Result { asked: string; flights: Actual[]; error?: string }
export type Results = Record<string, Result>
export type Requests = Record<string, string> // Schlüssel des Flugs und Zeitpunkt der Anfrage

const DAY = 86_400_000
const REACH = 9 // Tage; FlightAware gibt im privaten Tarif höchstens 10 Tage zurück heraus
const RETRY = 3_600_000
const WAIT = 60 * 60_000 // nach geplanter Ankunft; früher fehlt On-Block oft noch
const MANUAL = { count: 3, within: 5 * 60_000 } // eigene Abfragen je Gerät

/** Schlüssel aus Flugnummer und Datum, nur diese beiden gehen an FlightAware. */
export function requestKey(f: Pick<Flight, 'flightNumber' | 'date'>): string | null {
  const number = f.flightNumber.replace(/\s/g, '').toUpperCase()
  return /^[A-Z0-9]{2,3}\d{1,4}[A-Z]?$/.test(number) && /^\d{4}-\d\d-\d\d$/.test(f.date) ? `${number} ${f.date}` : null
}

/** Datum liegt im Zeitraum, den FlightAware herausgibt. */
export function withinReach(date: string, now: number) {
  const start = Date.parse(date)
  return start <= now && start >= Math.floor(now / DAY) * DAY - REACH * DAY
}

const complete = (r?: Result) => Boolean(r?.flights.some(a => (a.off && a.on) || a.cancelled || a.diverted))

/**
 * Flüge, die nach Plan gelandet sind und noch keine Zeiten oder keine Flugspur haben. `tracked` sind Flüge mit gespeicherter Spur.
 * Erneut frühestens nach einer Stunde. Fehlt nur noch die Spur, frühestens nach einem Tag.
 */
export function dueRequests(flights: Flight[], results: Results, requests: Requests, now: number, tracked = new Set<string>()): string[] {
  return flights.flatMap(f => {
    if (f.kind !== 'flight' || f.deleted || f.draft?.gone || (!f.draft && tracked.has(f.id)) || !withinReach(f.date, now)) return []
    const planned = f.scheduled ?? f
    const landed = Date.parse(`${f.date}T${planned.off}Z`) + (blockTime(planned.off, planned.on) ?? NaN) * 60_000
    const key = requestKey(f)
    if (!key || !(landed + WAIT < now)) return []
    const result = results[key]
    const timesDone = !f.draft || complete(result)
    const found = matching(result, f.dep)
    if (timesDone && (tracked.has(f.id) || found?.track || found?.cancelled)) return []
    return requests[key] && now - Date.parse(requests[key]) < (result && timesDone ? DAY : RETRY) ? [] : [key]
  })
}

/** Ergänzt Anfragen und lässt alte weg. */
export function addRequests(requests: Requests, keys: string[], now: number): Requests {
  const kept = Object.entries(requests).filter(([key]) => Date.parse(key.slice(-10)) > now - 30 * DAY)
  return { ...Object.fromEntries(kept), ...Object.fromEntries(keys.map(key => [key, new Date(now).toISOString()])) }
}

/** Prüft die Grenze für eigene Abfragen. Liefert die noch zählenden Zeitpunkte und die Wartezeit in ms, 0 wenn frei. */
export function manualLimit(asked: number[], now: number) {
  const recent = asked.filter(t => t <= now && now - t < MANUAL.within)
  return { recent, wait: recent.length < MANUAL.count ? 0 : recent[recent.length - MANUAL.count] + MANUAL.within - now }
}

/** Der passende Flug. Eine Flugnummer kann am selben Tag mehrere Strecken haben. */
export const matching = (r: Result | undefined, dep: string) =>
  r?.flights.find(a => a.dep === dep) ?? (dep ? undefined : r?.flights.length === 1 ? r.flights[0] : undefined)

export const clock = (iso: string) => iso.slice(11, 16)
