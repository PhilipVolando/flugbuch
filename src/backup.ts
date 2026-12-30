import { db } from './db'
import type { Aircraft, Defaults, Flight } from './model'

export interface Backup {
  app: 'flugbuch'
  version: 1
  createdAt: string
  flights: Flight[]
  aircraft: Aircraft[]
  defaults: Defaults[]
}

export async function createBackup(): Promise<Backup> {
  return db.transaction('r', db.flights, db.aircraft, db.defaults, async () => ({
    app: 'flugbuch' as const,
    version: 1 as const,
    createdAt: new Date().toISOString(),
    flights: await db.flights.toArray(),
    aircraft: await db.aircraft.toArray(),
    defaults: await db.defaults.toArray(),
  }))
}

const isRecord = (x: unknown): x is { id: string; updatedAt: string } =>
  typeof x === 'object' && x !== null &&
  typeof (x as { id?: unknown }).id === 'string' &&
  !Number.isNaN(Date.parse(String((x as { updatedAt?: unknown }).updatedAt)))

export function parseBackup(text: string): Backup {
  let data: Backup
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('Die Datei ist keine gültige Sicherung.')
  }
  if (data?.app !== 'flugbuch' || data.version !== 1 ||
      !Array.isArray(data.flights) || !data.flights.every(isRecord) ||
      !Array.isArray(data.aircraft) || !data.aircraft.every(isRecord) ||
      !Array.isArray(data.defaults) || !data.defaults.every(isRecord))
    throw new Error('Die Datei ist keine gültige Sicherung.')
  return data
}

/** Der neuere Stand gewinnt. Ein bestätigter oder gelöschter Flug geht aber immer vor einen Entwurf. */
function isNewer(next: Flight | Aircraft | Defaults, old: Flight | Aircraft | Defaults | undefined) {
  if (!old) return true
  const settled = (x: typeof next) => !('draft' in x && x.draft) || Boolean(x.deleted)
  if (settled(next) !== settled(old)) return settled(next)
  return old.updatedAt < next.updatedAt
}

/** Führt eine Sicherung mit dem Bestand zusammen. */
export async function mergeBackup(b: Backup): Promise<number> {
  return db.transaction('rw', db.flights, db.aircraft, db.defaults, async () => {
    let changed = 0
    for (const f of b.flights)
      if (isNewer(f, await db.flights.get(f.id))) { await db.flights.put(f); changed++ }
    for (const a of b.aircraft)
      if (isNewer(a, await db.aircraft.get(a.id))) { await db.aircraft.put(a); changed++ }
    for (const d of b.defaults)
      if (isNewer(d, await db.defaults.get(d.id))) { await db.defaults.put(d); changed++ }
    return changed
  })
}
