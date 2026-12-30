export type Operation = 'SP_SE' | 'SP_ME' | 'MP'

interface Synced {
  id: string
  updatedAt: string // ISO, UTC. Beim Zusammenführen gewinnt der neuere Stand.
  deleted?: boolean // Löschmarke, damit Löschungen auf andere Geräte übertragen werden können.
}

/** Ein Flug oder eine Simulatorsitzung. Alle Zeiten in UTC, alle Dauern in Minuten. */
export interface Flight extends Synced {
  kind: 'flight' | 'fstd'
  date: string // YYYY-MM-DD
  flightNumber: string
  dep: string
  off: string // HH:MM
  arr: string
  on: string // HH:MM, vor `off` bedeutet Ankunft am Folgetag
  aircraftId: string
  operation: Operation
  total: number
  picName: string
  crew: string // eine Person je Zeile
  landingsDay: number
  landingsNight: number
  night: number
  ifr: number
  pic: number
  copilot: number
  dual: number
  instructor: number
  remarks: string
  scheduled?: { off: string; on: string } // Planzeiten aus dem Kalender, UTC
  nightManual?: boolean // Nachtzeit von Hand geändert, sonst berechnet
  /** Gesetzt, solange ein importierter Flug noch nicht bestätigt ist. Zählt nicht zur Flugzeit. */
  draft?: { registration: string; type: string }
}

export interface Aircraft extends Synced {
  registration: string
  manufacturer: string
  type: string // Modell, zum Beispiel A330 941N
  icaoType: string // Typ nach ICAO Doc 8643, zum Beispiel A339
  fstd?: boolean // Simulator statt Flugzeug
}

export const roles = [
  ['pic', 'PIC'], ['copilot', 'Copilot'], ['dual', 'Schüler (Dual)'], ['instructor', 'Lehrer'],
] as const
export type Role = (typeof roles)[number][0]

/** Felder, die sich ausblenden lassen. */
export const optionalFields = [
  ...roles, ['ifr', 'IFR'], ['flightNumber', 'Flugnummer'], ['crew', 'Crew'], ['model', 'Modell'],
] as const
export type Optional = (typeof optionalFields)[number][0]

/** Vorbelegung für neue Flüge. */
export interface Defaults extends Synced {
  role: Role | ''
  flightNumber: string
  type: string
  registration: string
  dep: string
  arr: string
  ownName?: string // wird in der Crew-Liste ausgelassen
  hidden?: Optional[] // ausgeblendete Felder
}

export const noDefaults: Defaults = {
  id: 'defaults', updatedAt: '', role: '', flightNumber: '', type: '', registration: '', dep: '', arr: '',
}

export const emptyFlight = (): Flight => ({
  id: crypto.randomUUID(), updatedAt: '', kind: 'flight',
  date: new Date().toISOString().slice(0, 10),
  flightNumber: '', dep: '', off: '', arr: '', on: '', aircraftId: '', operation: 'SP_SE', total: 0, picName: '', crew: '',
  landingsDay: 0, landingsNight: 0, night: 0, ifr: 0,
  pic: 0, copilot: 0, dual: 0, instructor: 0, remarks: '',
})

export const aircraftKey = (registration: string) =>
  registration.toUpperCase().replace(/[^A-Z0-9]/g, '')

/** Erkennt Simulatoren an ihrer Kennung, etwa „DE-1A-123“ oder „FFS 1“. Muster geschätzt, daher im Eintrag änderbar. */
export const looksLikeFstd = (registration: string) =>
  /^([A-Z]{2}-\d[A-Z]-\d+|EU-[A-Z]\d{3,}|(SIM|FFS|FTD|FNPT|BITD|FSTD)([-_ \d].*)?)$/.test(registration.trim().toUpperCase())

/** „MUSTER, ERIKA ANNA“ wird zu „Erika Anna Muster“. */
export function properName(name: string) {
  const [last, first] = name.split(',').map(part => part.trim())
  return (first ? `${first} ${last}` : last).toLowerCase()
    .replace(/(^|[\s\-'’])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase())
}

/** Crew eines Flugs. Je Zeile steht optional zuerst die Position in Großbuchstaben. Ohne Crew zählt der PIC. */
export function crewMembers(f: Flight) {
  const members = (f.crew ?? '').split('\n').map(l => l.trim()).filter(Boolean).map(line => {
    const match = /^([A-Z]{2,3}) (.+)$/.exec(line)
    return match ? { position: match[1], name: match[2] } : { position: '', name: line }
  })
  return members.length || !f.picName ? members : [{ position: 'PIC', name: f.picName }]
}

export const showDate = (iso: string) => iso.split('-').reverse().join('.')

export const cleanRegistration = (registration: string) =>
  registration.toUpperCase().replace(/\s/g, '')

export function toMinutes(time: string): number | null {
  const match = /^(\d{1,3}):([0-5]\d)$/.exec(time.trim())
  return match ? Number(match[1]) * 60 + Number(match[2]) : null
}

export const formatMinutes = (minutes: number) =>
  `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`

export function blockTime(off: string, on: string): number | null {
  const a = toMinutes(off)
  const b = toMinutes(on)
  return a === null || b === null ? null : (b - a + 1440) % 1440
}

export function validate(f: Flight): string[] {
  const errors: string[] = []
  if (!f.date) errors.push('Datum fehlt.')
  if (f.kind === 'fstd') {
    if (!f.aircraftId) errors.push('Kennung des Simulators fehlt.')
    if (f.total <= 0) errors.push('Dauer der Sitzung fehlt.')
    return errors
  }
  if (!f.dep.trim() || !f.arr.trim()) errors.push('Abflug- oder Ankunftsort fehlt.')
  if (!f.off || !f.on) errors.push('Off-Block- oder On-Block-Zeit fehlt.')
  else if (f.total <= 0) errors.push('Off-Block und On-Block sind gleich.')
  if (!f.aircraftId) errors.push('Kennung fehlt.')
  if (!f.picName.trim()) errors.push('Name des PIC fehlt.')
  if (f.pic + f.copilot + f.dual + f.instructor === 0) errors.push('Funktionszeit fehlt.')
  const parts: [string, number][] = [
    ['Nacht', f.night], ['IFR', f.ifr], ['PIC', f.pic],
    ['Copilot', f.copilot], ['Schüler', f.dual], ['Lehrer', f.instructor],
  ]
  for (const [name, value] of parts)
    if (value > f.total) errors.push(`${name} ist länger als die Gesamtzeit.`)
  return errors
}

export function totals(flights: Flight[]) {
  const sum = (key: 'total' | 'night' | 'ifr' | 'pic' | 'copilot' | 'dual' | 'instructor', list: Flight[]) =>
    list.reduce((n, f) => n + f[key], 0)
  const real = flights.filter(f => f.kind === 'flight' && !f.draft)
  return {
    total: sum('total', real), pic: sum('pic', real), copilot: sum('copilot', real),
    dual: sum('dual', real), instructor: sum('instructor', real),
    night: sum('night', real), ifr: sum('ifr', real),
    fstd: sum('total', flights.filter(f => f.kind === 'fstd')),
    landings: real.reduce((n, f) => n + f.landingsDay + f.landingsNight, 0),
  }
}
