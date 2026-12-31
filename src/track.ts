import { matching, requestKey, type Results } from './actualTimes'
import type { Point } from './map'
import { project } from './map'
import type { Flight, Track } from './model'

/** Die Spur gehört noch zu diesem Flug. Nach einer Änderung von Datum oder Abflugort passt sie nicht mehr. */
export const belongs = (t: Track | undefined, f: Pick<Flight, 'date' | 'dep'>): t is Track =>
  Boolean(t && !t.deleted && t.date === f.date && t.dep === f.dep)

/** Spuren aus den Abfrageergebnissen für Flüge, die noch keine haben. Gleiche Ergebnisse liefern auf jedem Gerät den gleichen Eintrag. */
export function newTracks(flights: Flight[], tracks: Track[], results: Results): Track[] {
  const known = new Map(tracks.map(t => [t.id, t]))
  return flights.flatMap(f => {
    const key = f.kind === 'flight' && !f.deleted ? requestKey(f) : null
    if (!key || belongs(known.get(f.id), f)) return []
    const found = matching(results[key], f.dep)
    if (!found?.track || !(found.track.line?.length >= 4)) return []
    return [{ id: f.id, updatedAt: results[key].asked, date: f.date, dep: found.dep, arr: found.arr, ...found.track }]
  })
}

/** Linie in Kartenkoordinaten. Über die Datumsgrenze läuft die Länge schon in den Daten durchgehend weiter. */
export function trackLine(t: Pick<Track, 'line'>): Point[] {
  const points: Point[] = []
  for (let i = 0; i + 1 < t.line.length; i += 2) points.push(project([t.line[i] / 1000, t.line[i + 1] / 1000]))
  return points
}

export interface Frame { left: number; top: number; width: number; height: number }

/** Kartenausschnitt um die Spur, mit Rand für die Beschriftung. */
export function frame(points: Point[], ratio: number): Frame {
  const xs = points.map(p => p[0]), ys = points.map(p => p[1])
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const width = Math.max(.4, (right - left) * 1.5, (bottom - top) * 1.5 / ratio)
  return { left: (left + right - width) / 2, top: (top + bottom - width * ratio) / 2, width, height: width * ratio }
}
