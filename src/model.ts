export const operations = [
  ['SP_SE', 'Single-pilot, single-engine'], ['SP_ME', 'Single-pilot, multi-engine'], ['MP', 'Multi-pilot'],
] as const
export type Operation = (typeof operations)[number][0]

/** Kategorie des Luftfahrzeugs. Fehlt sie, gilt Flugzeug. */
export const categories = [['aeroplane', 'Aeroplane'], ['tmg', 'Touring motor glider (TMG)'], ['sailplane', 'Sailplane']] as const
export type Category = (typeof categories)[number][0]

/** Startarten für Segelflugzeuge mit den Kürzeln aus NfL 2021-2-602. */
export const launchMethods = [
  ['W', 'Winch'], ['F', 'Aerotow'], ['A', 'Car tow'], ['E', 'Self-launch'], ['G', 'Bungee'],
] as const
export type Launch = (typeof launchMethods)[number][0]

export interface Synced {
  id: string
  updatedAt: string // ISO, UTC. Beim Zusammenführen gewinnt der neuere Stand.
  deleted?: boolean // Löschmarke, damit Löschungen auf andere Geräte übertragen werden können.
}

/** Dienste ohne Flug. Rufbereitschaft zählt zu 25 % zur Dienstzeit (CS FTL.1.225 (b)). */
export const dutyTypes = [
  ['ground', 'Ground duty or training'], ['airport', 'Airport standby'], ['standby', 'Other standby (home, hotel)'],
  ['positioning', 'Positioning'],
] as const
export type DutyType = (typeof dutyTypes)[number][0]

/** Mitflug oder Fahrt im Auftrag des Arbeitgebers, um an einen anderen Ort zu kommen. Dienstzeit, aber keine Flugzeit (ORO.FTL.215). */
export const isPositioning = (f: Pick<Flight, 'kind' | 'dutyType'>) => f.kind === 'duty' && f.dutyType === 'positioning'

/** Ergänzungen zu den Dienstzeitgrenzen, die nicht aus den Zeiten hervorgehen. */
export interface FtlRules {
  extraPilots?: 1 | 2 // zusätzliche Flugbesatzung
  facility?: Facility // Klasse des Ruheplatzes, sonst gilt die des Flugzeugtyps
  extendedFdp?: boolean // Kommandantenentscheidung: längere FDP
  reducedRest?: boolean // Kommandantenentscheidung: kürzere Ruhe danach
}

/** Ein Flug, eine Simulatorsitzung oder ein anderer Dienst. Alle Zeiten in UTC, alle Dauern in Minuten. */
export interface Flight extends Synced {
  kind: 'flight' | 'fstd' | 'duty'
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
  pf?: boolean // selbst geflogen (PF) oder überwacht (PM); fehlt bei älteren Einträgen
  takeoffsDay?: number
  takeoffsNight?: number
  movementsManual?: boolean // Starts und Landungen von Hand gezählt, sonst aus PF/PM und Sonnenstand
  landingsDay: number
  landingsNight: number
  night: number
  ifr: number
  pic: number
  copilot: number // einschließlich PICUS
  picus?: number // Teil der Co-pilot-Zeit, der als PICUS zählt
  dual: number
  instructor: number
  launch?: Launch // nur bei Segelflugzeugen
  // Nur für die FAA (14 CFR 61.51). IFR-Zeit ist etwas anderes als Zeit allein nach Instrumenten.
  solo?: number
  instrumentActual?: number
  instrumentSimulated?: number
  remarks: string
  report?: string // Dienstbeginn (Check-in), HH:MM UTC
  checks?: ('lpc' | 'opc')[] // nur bei kind 'fstd': bestandene Checks
  dutyType?: DutyType // nur bei kind 'duty'; off und on sind dort Beginn und Ende
  scheduled?: { off: string; on: string } // Planzeiten aus dem Kalender, UTC
  nightManual?: boolean // Nachtzeit nicht berechnet, sondern aus einem Import oder von Hand
  ftl?: FtlRules // Angaben zum Dienst, stehen beim ersten Flug des Dienstes
  /** Gesetzt, solange ein importierter Flug noch nicht bestätigt ist. Zählt nicht zur Flugzeit. */
  draft?: {
    registration: string
    type: string
    gone?: boolean // steht nicht mehr im Kalender; keine Löschmarke, weil der Eintrag zurückkommen kann
  }
}

export interface Aircraft extends Synced {
  registration: string
  manufacturer: string
  type: string // Modell, zum Beispiel A330 941N
  icaoType: string // Typ nach ICAO Doc 8643, zum Beispiel A339
  fstd?: boolean // Simulator statt Flugzeug
  operation?: Operation // gilt für neue Flüge mit diesem Flugzeug
  category?: Category
}

/** Nachweis mit Ablaufdatum: Medical, Rating, Sprachlevel oder anderes. */
export interface Expiry extends Synced {
  kind: 'medical' | 'rating' | 'language' | 'other'
  name: string
  expires: string // YYYY-MM-DD, letzter gültiger Tag; leer bedeutet unbefristet
  remind: number // Erinnerung so viele Tage vorher
}

/** Unterschrift des PIC zu einem Flug, `id` ist die des Flugs. */
export interface Signature extends Synced {
  png: string // Base64, Graustufen ohne Transparenz, nicht interlaced; leer, wenn gelöscht
  signedAt?: string // ISO, UTC; fehlt bei übernommenen Unterschriften, dort steht das Datum nur im Bild
}

/** Vereinfachte Flugspur zu einem Flug, `id` ist die des Flugs. Die Quelle ist austauschbar, das Format nicht daran gebunden. */
export interface Track extends Synced {
  source: string // Anzeigename, zum Beispiel FlightAware
  date: string // Flug, zu dem die Spur geholt wurde
  dep: string
  arr: string
  takeoff: string // ISO, UTC
  landing: string
  line: number[] // abwechselnd Breite und Länge in Tausendstelgrad
}

export const roles = [
  ['pic', 'PIC'], ['copilot', 'Co-pilot'], ['dual', 'Dual'], ['instructor', 'Instructor'],
] as const
export type Role = (typeof roles)[number][0]

/** Felder, die sich ausblenden lassen. */
export const optionalFields = [
  ...roles, ['ifr', 'IFR'], ['flightNumber', 'Flight number'], ['crew', 'Crew'],
] as const
export type Optional = (typeof optionalFields)[number][0]

/** Art der belastenden Dienstfolge nach ORO.FTL.105 (8). */
export type ScheduleType = 'early' | 'late'

/** Vorbelegung für neue Flüge. */
export interface Defaults extends Synced {
  role: Role | ''
  flightNumber: string
  // type, registration, dep und arr belegen nichts mehr vor. Sie bleiben, weil ältere Sicherungen sie enthalten.
  type: string
  registration: string
  dep: string
  arr: string
  ownName?: string // wird in der Crew-Liste ausgelassen
  address?: string // steht wie die Lizenznummer auf dem Deckblatt des Exports
  licenceNumber?: string
  faa?: boolean // Felder für die FAA im Flugeintrag zeigen
  hidden?: Optional[] // ausgeblendete Felder
  homeBase?: string // ICAO-Code, zugleich Abflugort neuer Flüge
  // Werte, die EASA dem Betreiber überlässt, in Minuten. Fehlt einer, gilt operatorDefaults und er ist nicht bestätigt.
  postFlight?: number // Dienst nach dem letzten On-Block
  reportBefore?: number // Check-in vor dem Off-Block, wenn beim Flug keiner steht
  travelTime?: number // Weg vom Flughafen zur Unterkunft auswärts
  scheduleType?: ScheduleType // legt die Behörde des Betreibers fest
  restFacilities?: Record<string, Facility | 0> // Ruheplatz für Piloten je ICAO-Typ, 0 bedeutet keiner
}

/** Klasse des Ruheplatzes nach CS FTL.1.205 (c). */
export type Facility = 1 | 2 | 3
const presetFacilities: Record<string, Facility | 0> = { A339: 1 }
export const facilitiesOf = (d: Defaults): Record<string, Facility | 0> => ({ ...presetFacilities, ...d.restFacilities })

/** Annahmen, bis eigene Werte eingetragen oder diese bestätigt sind. 30 min Weg ist die Schwelle aus GM1 ORO.FTL.235 (b). */
export interface OperatorValues { reportBefore: number; postFlight: number; travelTime: number; scheduleType: ScheduleType }
export const operatorDefaults: OperatorValues = { reportBefore: 60, postFlight: 30, travelTime: 30, scheduleType: 'early' }
export const operatorKeys = Object.keys(operatorDefaults) as (keyof OperatorValues)[]
export const operatorValues = (d: Defaults): OperatorValues => ({
  reportBefore: d.reportBefore ?? operatorDefaults.reportBefore,
  postFlight: d.postFlight ?? operatorDefaults.postFlight,
  travelTime: d.travelTime ?? operatorDefaults.travelTime,
  scheduleType: d.scheduleType ?? operatorDefaults.scheduleType,
})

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

/** Ende eines Eintrags in UTC als „YYYY-MM-DDTHH:MM“. Ankunft vor Abflug bedeutet Folgetag. */
export function endOf(f: Flight) {
  if (!f.date || !f.off || !f.on) return `${f.date}T23:59`
  const day = new Date(Date.parse(`${f.date}T00:00Z`) + (f.on < f.off ? 86_400_000 : 0))
  return `${day.toISOString().slice(0, 10)}T${f.on}`
}

/** Vorlage für den Rückflug. Zeiten, Flugnummer und Landungen bleiben leer, weil sie nicht feststehen. */
export const returnFlight = (f: Flight): Flight => ({
  ...emptyFlight(), date: endOf(f).slice(0, 10), dep: f.arr, arr: f.dep,
  aircraftId: f.aircraftId, operation: f.operation, picName: f.picName, crew: f.crew,
  pic: f.pic, copilot: f.copilot, dual: f.dual, instructor: f.instructor,
  ...(f.draft && { draft: { registration: f.draft.registration, type: f.draft.type } }),
})

/** „A330 900“ wird zu „A330-900“. Bezeichnungen ohne Variantennummer bleiben unverändert. */
export const variantName = (type: string) => type.trim().replace(/^([A-Z]{0,2}\d{2,3}) (\d\w*)$/i, '$1-$2')

/**
 * Art der Operation eines Flugzeugs: wie dort hinterlegt, sonst wie auf dem letzten Flug damit,
 * sonst wie bei anderen eigenen Flugzeugen desselben Typs.
 */
export function operationOf(id: string, icaoType: string, aircraft: Aircraft[], flights: Flight[]): Operation | undefined {
  const own = (key: string) => aircraft.find(a => a.id === key)?.operation ??
    flights.filter(f => f.kind === 'flight' && !f.draft && f.aircraftId === key)
      .reduce<Flight | undefined>((a, f) => (!a || f.date > a.date ? f : a), undefined)?.operation
  const direct = own(id)
  if (direct || !icaoType) return direct
  for (const a of aircraft)
    if (a.icaoType === icaoType && !a.fstd) {
      const found = own(a.id)
      if (found) return found
    }
}

/** Kategorie wie beim Flugzeug hinterlegt, sonst wie bei anderen eigenen Flugzeugen desselben Typs. */
export const categoryOf = (id: string, icaoType: string, aircraft: Aircraft[]): Category | undefined =>
  aircraft.find(a => a.id === id)?.category ?? (icaoType ? aircraft.find(a => a.icaoType === icaoType && a.category && !a.fstd)?.category : undefined)

export const aircraftKey = (registration: string) =>
  registration.toUpperCase().replace(/[^A-Z0-9]/g, '')

/** Erkennt Simulatoren an ihrer Kennung, etwa „DE-1A-123“ oder „FFS 1“. Muster geschätzt, daher im Eintrag änderbar. */
export const looksLikeFstd = (registration: string) =>
  /^([A-Z]{2}-?\d[A-Z]-?\d+|EU-[A-Z]\d{3,}|(SIM|FFS|FTD|FNPT|BITD|FSTD)([-_ \d].*)?)$/.test(registration.trim().toUpperCase())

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

/** Kabinenbesatzung nach dem Kürzel im Dienstplan. Ohne Kürzel gilt jemand als Pilot. */
export const isCabin = (position: string) => position !== '' && !/^(PIC|CP|FO|SFO|SO|SF|CR|RC|RP)$/.test(position)

/** Zeile des zweiten Piloten in der Crew: Position FO oder SFO, sonst die mit dem eigenen Namen. */
function secondLine(f: Flight, ownName: string) {
  const members = crewMembers(f)
  const first = members.findIndex(m => m.position === 'FO')
  const officer = first >= 0 ? first : members.findIndex(m => m.position === 'SFO')
  const own = ownName.trim().toLowerCase()
  return officer >= 0 ? officer : members.findIndex(m => own && m.name.toLowerCase() === own && m.name !== f.picName)
}

/** Name des zweiten Piloten. Steht keiner in der Crew, gilt der eigene Name, außer man ist selbst der PIC. */
export function secondPilot(f: Flight, ownName: string) {
  const own = ownName.trim()
  return crewMembers(f)[secondLine(f, own)]?.name ?? (f.picName.trim().toLowerCase() === own.toLowerCase() ? '' : own)
}

/** Crew ohne die Zeilen mit dem eigenen Namen. */
export const otherCrew = (f: Flight, ownName: string) => (f.crew ?? '').split('\n').filter(line => {
  const own = ownName.trim().toLowerCase()
  return !own || line.trim().replace(/^[A-Z]{2,3} /, '').toLowerCase() !== own
}).join('\n')

/** Trägt den zweiten Piloten in die Crew ein. Er wird nur dort gespeichert. */
export function withSecondPilot(f: Flight, name: string, ownName: string): string {
  const members = crewMembers(f)
  const lines = members.map(m => [m.position === 'PIC' ? (f.operation === 'MP' ? 'CP' : '') : m.position, m.name].filter(Boolean).join(' '))
  const at = secondLine(f, ownName)
  const clean = name.trim()
  const position = at >= 0 ? members[at].position : f.operation === 'MP' ? 'FO' : ''
  const line = clean && [position, clean].filter(Boolean).join(' ')
  if (at >= 0) lines.splice(at, 1, ...(line ? [line] : []))
  else if (line) lines.splice(1, 0, line)
  return lines.join('\n')
}

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** „2026-03-05“ wird zu „05 Mar 2026“, „2026-03“ zu „Mar 2026“. */
export function showDate(iso: string) {
  const [year, month, day] = iso.split('-')
  return [day, months[Number(month) - 1], year].filter(Boolean).join(' ')
}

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
  if (!f.date) errors.push('Date is missing.')
  if (f.kind === 'fstd') {
    if (!f.aircraftId) errors.push('Simulator ID is missing.')
    if (f.total <= 0) errors.push('Session time is missing.')
    return errors
  }
  if (f.kind === 'duty') {
    if (isPositioning(f) && (!f.dep.trim() || !f.arr.trim())) errors.push('Departure or arrival is missing.')
    if (!f.off || !f.on) errors.push('Start or end is missing.')
    else if (f.total <= 0) errors.push('Start and end are the same.')
    return errors
  }
  if (!f.dep.trim() || !f.arr.trim()) errors.push('Departure or arrival is missing.')
  if (!f.off || !f.on) errors.push('Off-block or on-block time is missing.')
  else if (f.total <= 0) errors.push('Off-block and on-block are the same.')
  if (!f.aircraftId) errors.push('Registration is missing.')
  if (!f.picName.trim()) errors.push('Name of PIC is missing.')
  if (f.pic + f.copilot + f.dual + f.instructor === 0) errors.push('Function time is missing.')
  const parts: [string, number][] = [
    ['Night', f.night], ['IFR', f.ifr], ['PIC', f.pic],
    ['Co-pilot', f.copilot], ['Dual', f.dual], ['Instructor', f.instructor],
    ['Solo', f.solo ?? 0], ['Instrument', (f.instrumentActual ?? 0) + (f.instrumentSimulated ?? 0)],
  ]
  for (const [name, value] of parts)
    if (value > f.total) errors.push(`${name} time is longer than the total time.`)
  return errors
}

/** PICUS ist Teil der Co-pilot-Zeit, Summen weisen beides getrennt aus. Ältere Einträge tragen nur den Vermerk „PICUS“. */
export const picusTime = (f: Flight) => f.picus ?? (/\bpicus\b/i.test(f.remarks) ? f.copilot : 0)

export function totals(flights: Flight[]) {
  const sum = (key: 'total' | 'night' | 'ifr' | 'pic' | 'copilot' | 'dual' | 'instructor', list: Flight[]) =>
    list.reduce((n, f) => n + f[key], 0)
  const real = flights.filter(f => f.kind === 'flight' && !f.draft)
  return {
    total: sum('total', real), pic: sum('pic', real), copilot: real.reduce((n, f) => n + f.copilot - picusTime(f), 0),
    dual: sum('dual', real), instructor: sum('instructor', real),
    picus: real.reduce((n, f) => n + picusTime(f), 0),
    night: sum('night', real), ifr: sum('ifr', real),
    fstd: sum('total', flights.filter(f => f.kind === 'fstd')),
    takeoffs: real.reduce((n, f) => n + (f.takeoffsDay ?? 0) + (f.takeoffsNight ?? 0), 0),
    landings: real.reduce((n, f) => n + f.landingsDay + f.landingsNight, 0),
  }
}
