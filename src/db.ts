import Dexie, { type EntityTable } from 'dexie'
import type { Aircraft, Defaults, Flight } from './model'

/** Zugang für den Abgleich. Bleibt auf dem Gerät und ist nicht Teil der Sicherung. */
interface Connection {
  id: 'github'
  repo: string
  token: string
  lastSync: string
  error?: string
}

export const db = new Dexie('flugbuch') as Dexie & {
  flights: EntityTable<Flight, 'id'>
  aircraft: EntityTable<Aircraft, 'id'>
  defaults: EntityTable<Defaults, 'id'>
  connection: EntityTable<Connection, 'id'>
}
db.version(1).stores({ flights: 'id, date', aircraft: 'id', defaults: 'id' })
db.version(2).stores({ connection: 'id' })

const now = () => new Date().toISOString()

export const saveFlight = (f: Flight) => db.flights.put({ ...f, updatedAt: now() })
export const saveAircraft = (a: Aircraft) => db.aircraft.put({ ...a, updatedAt: now() })
export const saveDefaults = (d: Defaults) => db.defaults.put({ ...d, updatedAt: now() })
export const deleteFlight = (id: string) => db.flights.update(id, { deleted: true, updatedAt: now() })
