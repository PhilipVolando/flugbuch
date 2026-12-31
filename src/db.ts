import Dexie, { type EntityTable } from 'dexie'
import type { Expense } from './expenses'
import type { Aircraft, Defaults, Expiry, Flight, Signature, Track } from './model'

/** Zugang für den Abgleich. Bleibt auf dem Gerät und ist nicht Teil der Sicherung. */
interface Connection {
  id: 'github'
  repo: string
  token: string
  lastSync: string
  error?: string
  trackSha?: string // ebenso für die Flugspuren
  expensesSha?: string // ebenso für die Kosten
  signatureSha?: string // zuletzt abgeglichener Stand der Unterschriften, leer nach örtlicher Änderung
}

export const db = new Dexie('flugbuch') as Dexie & {
  flights: EntityTable<Flight, 'id'>
  aircraft: EntityTable<Aircraft, 'id'>
  defaults: EntityTable<Defaults, 'id'>
  expiries: EntityTable<Expiry, 'id'>
  signatures: EntityTable<Signature, 'id'>
  expenses: EntityTable<Expense, 'id'>
  tracks: EntityTable<Track, 'id'>
  connection: EntityTable<Connection, 'id'>
}
db.version(1).stores({ flights: 'id, date', aircraft: 'id', defaults: 'id' })
db.version(2).stores({ connection: 'id' })
db.version(3).stores({ expiries: 'id' })
db.version(4).stores({ signatures: 'id' })
db.version(5).stores({ expenses: 'id' })
db.version(6).stores({ tracks: 'id' })

const now = () => new Date().toISOString()

export const saveFlight = (f: Flight) => db.flights.put({ ...f, updatedAt: now() })
export const saveAircraft = (a: Aircraft) => db.aircraft.put({ ...a, updatedAt: now() })
export const saveDefaults = (d: Defaults) => db.defaults.put({ ...d, updatedAt: now() })
export const deleteFlight = (id: string) => db.flights.update(id, { deleted: true, updatedAt: now() })
export const saveExpiry = (e: Expiry) => db.expiries.put({ ...e, updatedAt: now() })
export const deleteExpiry = (id: string) => db.expiries.update(id, { deleted: true, updatedAt: now() })

/** Neue Unterschrift oder Löschung. Der nächste Abgleich überträgt sie. */
async function putSignature(s: Omit<Signature, 'updatedAt'>) {
  await db.signatures.put({ ...s, updatedAt: now() })
  await db.connection.update('github', { signatureSha: '' })
}
export const saveSignature = (id: string, png: string, signedAt?: string) => putSignature({ id, png, signedAt })
export const deleteSignature = (id: string) => putSignature({ id, png: '', deleted: true })

/** Kosten für die Steuererklärung. Sie liegen in einer eigenen Datei, nicht bei den Flügen. */
export async function saveExpense(e: Expense) {
  await db.expenses.put({ ...e, updatedAt: now() })
  await db.connection.update('github', { expensesSha: '' })
}

/** Flugspuren. Sie liegen wie die Unterschriften in einer eigenen Datei. */
export async function saveTracks(tracks: Track[]) {
  if (!tracks.length) return
  await db.tracks.bulkPut(tracks)
  await db.connection.update('github', { trackSha: '' })
}
export async function deleteTrack(id: string) {
  const old = await db.tracks.get(id)
  if (old && !old.deleted) await saveTracks([{ ...old, line: [], deleted: true, updatedAt: now() }])
}
