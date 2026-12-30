/*
 * Nacht nach FCL.010, Anhang I der Verordnung (EU) Nr. 1178/2011: Ende der bürgerlichen
 * Abenddämmerung bis Beginn der bürgerlichen Morgendämmerung (Sonne 6° unter dem Horizont).
 * Näherung: gleichmäßiger Flug auf dem Großkreis zwischen Off-Block und On-Block.
 */
export type Position = [lat: number, lon: number, zone?: number]

const rad = Math.PI / 180

/** Sonnenhöhe in Grad, ohne Refraktion (Näherungsformel des Astronomical Almanac). */
export function sunElevation(time: number, [lat, lon]: Position): number {
  const d = time / 86_400_000 - 10957.5 // Tage seit 2000-01-01 12:00 UTC
  const g = (357.529 + 0.98560028 * d) * rad
  const l = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad
  const e = (23.439 - 0.00000036 * d) * rad
  const rightAscension = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l))
  const declination = Math.asin(Math.sin(e) * Math.sin(l))
  const hourAngle = (280.46061837 + 360.98564737 * d + lon) * rad - rightAscension
  return Math.asin(
    Math.sin(lat * rad) * Math.sin(declination) +
    Math.cos(lat * rad) * Math.cos(declination) * Math.cos(hourAngle),
  ) / rad
}

type Vector = [number, number, number]
const toVector = ([lat, lon]: Position): Vector => [
  Math.cos(lat * rad) * Math.cos(lon * rad),
  Math.cos(lat * rad) * Math.sin(lon * rad),
  Math.sin(lat * rad),
]

export function alongRoute(from: Position, to: Position, fraction: number): Position {
  const a = toVector(from)
  const b = toVector(to)
  const angle = Math.acos(Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])))
  if (angle < 1e-9) return from
  const p = Math.sin((1 - fraction) * angle) / Math.sin(angle)
  const q = Math.sin(fraction * angle) / Math.sin(angle)
  const [x, y, z] = a.map((v, i) => p * v + q * b[i]) as Vector
  return [Math.atan2(z, Math.hypot(x, y)) / rad, Math.atan2(y, x) / rad]
}

/** Nachtminuten eines Flugs. `date` und `off` in UTC, `total` in Minuten. */
export function nightMinutes(date: string, off: string, total: number, from: Position, to: Position): number {
  const start = Date.parse(`${date}T${off}:00Z`)
  let night = 0
  for (let minute = 0; minute < total; minute++) {
    const middle = minute + 0.5
    if (sunElevation(start + middle * 60_000, alongRoute(from, to, middle / total)) < -6) night++
  }
  return night
}

/** Ob Start und Landung in der Nacht liegen, nach derselben Definition. Näherung: Off-Block und On-Block. */
export function nightMovements(date: string, off: string, total: number, from: Position, to: Position) {
  const start = Date.parse(`${date}T${off}:00Z`)
  return { takeoff: sunElevation(start, from) < -6, landing: sunElevation(start + total * 60_000, to) < -6 }
}

export interface Airports {
  zones: string[]
  positions: Record<string, Position>
  iata: Record<string, string>
}

/** Zeitzone eines Flugplatzes, zum Beispiel „Europe/Berlin“. */
export const zoneOf = (code: string | undefined, airports: Airports | undefined) =>
  airports?.zones[airports.positions[code ?? '']?.[2] ?? -1]

/** Übersetzt einen IATA-Code in den ICAO-Code. Unbekanntes bleibt unverändert. */
export function toIcao(code: string, airports: Airports | undefined) {
  const clean = code.trim().toUpperCase()
  return airports?.iata[clean] ?? clean
}

let airports: Promise<Airports> | undefined

/** Flugplatzdaten. Die Datei liegt in der App und ist offline verfügbar. */
export function loadAirports(): Promise<Airports> {
  airports ??= fetch(`${import.meta.env.BASE_URL}airports.json`).then(r => {
    if (!r.ok) throw new Error('airports.json fehlt')
    return r.json()
  })
  airports.catch(() => { airports = undefined })
  return airports
}
