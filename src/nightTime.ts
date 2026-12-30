import { db } from './db'
import { blockTime, type Flight } from './model'
import { loadAirports, nightMinutes, type Airports } from './night'

/** Berechnet die Nachtzeit. Nur bei unbekannten Flugplätzen bleibt der Wert aus der Datei. */
export function withNight(f: Flight, { positions }: Airports): Flight {
  const [from, to] = [positions[f.dep], positions[f.arr]]
  const total = blockTime(f.off, f.on)
  if (f.kind !== 'flight' || !total || !/^\d{4}-\d\d-\d\d$/.test(f.date) || !from || !to) return f
  return { ...f, night: nightMinutes(f.date, f.off, total, from, to), nightManual: false }
}

/** Berechnet übernommene Nachtzeiten im Bestand neu. Einmal berechnete Flüge werden nicht mehr angefasst. */
export async function recalculateNight(): Promise<number> {
  const airports = await loadAirports()
  const updatedAt = new Date().toISOString()
  return db.transaction('rw', db.flights, async () => {
    let changed = 0
    for (const old of await db.flights.toArray()) {
      if (!old.nightManual || old.deleted || old.draft) continue
      const next = withNight(old, airports)
      if (next === old) continue
      await db.flights.put({ ...next, updatedAt })
      changed++
    }
    return changed
  })
}
