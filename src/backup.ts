import { db } from './db'
import type { Expense } from './expenses'
import type { Aircraft, Defaults, Expiry, Flight, Signature, Track } from './model'

export interface Backup {
  app: 'flugbuch'
  version: 1
  createdAt: string
  flights: Flight[]
  aircraft: Aircraft[]
  defaults: Defaults[]
  expiries?: Expiry[] // fehlt in älteren Sicherungen
  expenses?: Expense[] // wie die Unterschriften
  tracks?: Track[] // wie die Unterschriften
  signatures?: Signature[] // nur in der Sicherungsdatei, der Abgleich führt sie getrennt
}

export async function createBackup(): Promise<Backup> {
  return db.transaction('r', db.flights, db.aircraft, db.defaults, db.expiries, async () => ({
    app: 'flugbuch' as const,
    version: 1 as const,
    createdAt: new Date().toISOString(),
    flights: await db.flights.toArray(),
    aircraft: await db.aircraft.toArray(),
    defaults: await db.defaults.toArray(),
    expiries: await db.expiries.toArray(),
  }))
}

/** Vollständige Sicherung einschließlich der Unterschriften. */
export const createFullBackup = async (): Promise<Backup> =>
  ({ ...await createBackup(), signatures: await db.signatures.toArray(), expenses: await db.expenses.toArray(), tracks: await db.tracks.toArray() })

const isRecord = (x: unknown): x is { id: string; updatedAt: string } =>
  typeof x === 'object' && x !== null &&
  typeof (x as { id?: unknown }).id === 'string' &&
  !Number.isNaN(Date.parse(String((x as { updatedAt?: unknown }).updatedAt)))

export function parseBackup(text: string): Backup {
  let data: Backup
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('This file is not a valid backup.')
  }
  if (data?.app !== 'flugbuch' || data.version !== 1 ||
      !Array.isArray(data.flights) || !data.flights.every(isRecord) ||
      !Array.isArray(data.aircraft) || !data.aircraft.every(isRecord) ||
      !Array.isArray(data.defaults) || !data.defaults.every(isRecord) ||
      (data.expiries !== undefined && (!Array.isArray(data.expiries) || !data.expiries.every(isRecord))))
    throw new Error('This file is not a valid backup.')
  if (data.signatures !== undefined) checkSignatures(data.signatures)
  if (data.expenses !== undefined) checkExpenses(data.expenses)
  if (data.tracks !== undefined) checkTracks(data.tracks)
  return data
}

/** Wirft, wenn es keine Liste von Unterschriften ist. */
export function checkSignatures(list: unknown): asserts list is Signature[] {
  if (!Array.isArray(list) || !list.every(s => isRecord(s) && /^[A-Za-z0-9+/]*=*$/.test(String((s as { png?: unknown }).png))))
    throw new Error('The signatures cannot be read.')
}

/** Wirft, wenn es keine Liste von Kosten ist. */
export function checkExpenses(list: unknown): asserts list is Expense[] {
  if (!Array.isArray(list) || !list.every(e => isRecord(e) && ['trip', 'cost', 'pass', 'room', 'meals', 'gap', 'settings'].includes(String((e as { kind?: unknown }).kind))))
    throw new Error('The expenses cannot be read.')
}

/** Wirft, wenn es keine Liste von Flugspuren ist. */
export function checkTracks(list: unknown): asserts list is Track[] {
  const numbers = (x: unknown) => Array.isArray(x) && x.every(n => typeof n === 'number')
  if (!Array.isArray(list) || !list.every(t => isRecord(t) && numbers((t as { line?: unknown }).line)))
    throw new Error('The flight tracks cannot be read.')
}

/** Der neuere Stand gewinnt. Ein bestätigter oder gelöschter Flug geht aber immer vor einen Entwurf. */
function isNewer(next: Flight | Aircraft | Defaults | Expiry | Signature | Expense | Track, old: typeof next | undefined) {
  if (!old) return true
  const settled = (x: typeof next) => !('draft' in x && x.draft) || Boolean(x.deleted)
  if (settled(next) !== settled(old)) return settled(next)
  return old.updatedAt < next.updatedAt
}

/** Führt eine Sicherung mit dem Bestand zusammen. */
export async function mergeBackup(b: Backup): Promise<number> {
  return db.transaction('rw', db.flights, db.aircraft, db.defaults, db.expiries, async () => {
    let changed = 0
    for (const f of b.flights)
      if (isNewer(f, await db.flights.get(f.id))) { await db.flights.put(f); changed++ }
    for (const a of b.aircraft)
      if (isNewer(a, await db.aircraft.get(a.id))) { await db.aircraft.put(a); changed++ }
    for (const d of b.defaults)
      if (isNewer(d, await db.defaults.get(d.id))) { await db.defaults.put(d); changed++ }
    for (const e of b.expiries ?? [])
      if (isNewer(e, await db.expiries.get(e.id))) { await db.expiries.put(e); changed++ }
    return changed
  })
}

/** Führt Unterschriften zusammen und meldet, wie viele sich geändert haben. */
export async function mergeSignatures(list: Signature[]): Promise<number> {
  return db.transaction('rw', db.signatures, async () => {
    let changed = 0
    for (const s of list)
      if (isNewer(s, await db.signatures.get(s.id))) { await db.signatures.put(s); changed++ }
    return changed
  })
}

/** Führt Kosten zusammen und meldet, wie viele sich geändert haben. */
export async function mergeExpenses(list: Expense[]): Promise<number> {
  return db.transaction('rw', db.expenses, async () => {
    let changed = 0
    for (const e of list)
      if (isNewer(e, await db.expenses.get(e.id))) { await db.expenses.put(e); changed++ }
    return changed
  })
}

/** Führt Flugspuren zusammen und meldet, wie viele sich geändert haben. */
export async function mergeTracks(list: Track[]): Promise<number> {
  return db.transaction('rw', db.tracks, async () => {
    let changed = 0
    for (const t of list)
      if (isNewer(t, await db.tracks.get(t.id))) { await db.tracks.put(t); changed++ }
    return changed
  })
}
