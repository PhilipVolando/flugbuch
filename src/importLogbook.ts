import { db } from './db'
import {
  aircraftKey, blockTime, cleanRegistration, crewMembers, emptyFlight, looksLikeFstd, validate, type Aircraft, type Flight,
} from './model'
import { withNight } from './nightTime'
import { loadAirports, toIcao, type Airports } from './night'
import { decode, readCsv, readXlsx, unzip } from './table'

/**
 * Inhalt einer Datei. `warnings` nennt Einträge, die übernommen werden, aber geprüft werden sollten,
 * `unread` die Spalten einer Tabelle, deren Werte nicht übernommen werden.
 */
export interface Logbook { flights: Flight[]; aircraft: Aircraft[]; skipped: string[]; warnings: string[]; unread?: string[] }

interface Context {
  airports: Airports
  ownName: string
  knownNames: string[] // Schreibweise „Vorname Nachname“ aus vorhandenen Einträgen
}

const clock = (minutes: number) => {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}
const label = (f: Flight) =>
  [f.date, f.off, f.kind === 'fstd' ? 'Simulator' : `${f.dep || '?'}–${f.arr || '?'}`].filter(Boolean).join(' ')

/** Codes, die in den Flugplatzdaten fehlen, weil sie nicht mehr oder nur inoffiziell vergeben sind. */
const formerCodes: Record<string, string> = { PBI: 'KPBI', QXH: 'EDAZ' }
const airport = (code: string, airports: Airports) => {
  const icao = toIcao(code, airports)
  return formerCodes[icao] ?? icao
}

const icaoTypes: [RegExp, string][] = [
  [/^A?318/, 'A318'], [/^A?319.*N/, 'A19N'], [/^A?319/, 'A319'],
  [/^A?320.*(N|2[57]1)/, 'A20N'], [/^A?321.*(N|2[57][12])/, 'A21N'], [/^A?32[01]/, ''],
  [/^A?330.*[89]\d\d/, ''], [/^A?330.*2\d\d/, 'A332'], [/^A?330.*3\d\d/, 'A333'],
  [/^(B?737).*3\d\d/, 'B733'], [/^(B?737).*7\d\d/, 'B737'], [/^(B?737).*8\d\d/, 'B738'],
  [/^PA-?28/, 'P28A'], [/^C-?172/, 'C172'],
]
/** Typ nach ICAO Doc 8643 aus Modell und Variante. Unklares bleibt leer. */
export function icaoType(model: string, variant: string) {
  const m = model.trim().toUpperCase()
  const text = `${m} ${variant.trim().toUpperCase()}`
  if (/^A?330.* 9\d\d/.test(text)) return 'A339'
  if (/^A?330.* 8\d\d/.test(text)) return 'A338'
  const found = icaoTypes.find(([pattern]) => pattern.test(text))?.[1]
  if (found) return found
  const plain = /^3[23]\d$/.test(m) ? `A${m}` : m
  // „A330“ ohne Variante und „B737“ ohne Variante sind mehrdeutig.
  return /^[A-Z][A-Z0-9]{2,3}$/.test(plain) && /\d/.test(plain) && plain !== 'A330' && plain !== 'B737' ? plain : ''
}

const capital = (name: string) => name === name.toUpperCase() || name === name.toLowerCase()
  ? name.toLowerCase().replace(/(^|[\s\-'’])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase())
  : name
const nameKey = (name: string) => name.toLowerCase().split(/[\s,]+/).filter(Boolean).sort().join(' ')

/** Setzt den Vornamen nach vorn. Ohne Komma gilt das letzte Wort als Vorname, wenn `lastFirst` gesetzt ist. */
function personName(name: string, lastFirst: boolean, known: Map<string, string>) {
  const clean = name.trim().replace(/\s+/g, ' ')
  const same = known.get(nameKey(clean))
  if (same) return same
  const comma = clean.split(',').map(p => p.trim())
  if (comma.length === 2) return capital(`${comma[1]} ${comma[0]}`.trim())
  const words = clean.split(' ')
  return capital(lastFirst && words.length > 1 ? [words.at(-1), ...words.slice(0, -1)].join(' ') : clean)
}

const knownNames = (names: string[]) => new Map(names.map(n => [nameKey(n), n]))

/** Prüft die Einträge. Ohne Zeit oder Strecke ist ein Eintrag nicht verwendbar, andere Lücken werden nur gemeldet. */
function collect(entries: Flight[], airports: Airports, aircraft: Map<string, Aircraft>, warnings: string[], skipped: string[]): Logbook {
  const flights: Flight[] = []
  for (const entry of entries) {
    const f = withNight(entry, airports)
    const errors = validate(f)
    if (!/^\d{4}-\d\d-\d\d$/.test(f.date) || f.total <= 0 || (f.kind === 'flight' && (!f.dep || !f.arr || !f.off || !f.on)))
      skipped.push(`${label(f)}: ${f.date && f.dep && f.arr && f.off && f.on ? 'No flight time.' : errors[0] ?? 'Incomplete.'}`)
    else {
      flights.push(f)
      if (errors.length) warnings.push(`${label(f)}: ${errors.join(' ')}`)
    }
  }
  const used = new Set(flights.map(f => f.aircraftId))
  const planes = [...aircraft.values()].filter(a => used.has(a.id))
  const untyped = planes.filter(a => !a.icaoType).map(a => a.registration)
  if (untyped.length) warnings.push(`No ICAO type found for: ${untyped.join(', ')}. Please add it under Aircraft.`)
  return { flights, aircraft: planes, skipped, warnings }
}

// ---------- PilotLog (JSON) ----------

type Meta = Record<string, unknown>
const NOBODY = /^[0-]*$/
const SELF = '00000000-0000-0000-0000-000000000001'

/**
 * Der Export nennt Flugplätze nur mit internen Nummern. Die Codes stehen aber am Ende des Suchtexts,
 * etwa „20260305:H08:AAABBB“ oder „20260305:100AAABBB“. Bei sieben Zeichen entscheiden die übrigen Flüge.
 */
export function airfieldCodes(flights: { dep: string; arr: string; search: string }[], airports: Airports) {
  const votes = new Map<string, Map<string, number>>()
  const vote = (id: string, code: string) => {
    const counts = votes.get(id) ?? new Map<string, number>()
    votes.set(id, counts.set(code, (counts.get(code) ?? 0) + 1))
  }
  const known = (code: string) => code.length === 3 ? code in airports.iata : code in airports.positions
  const unclear: { dep: string; arr: string; tail: string }[] = []
  for (const { dep, arr, search } of flights) {
    const rest = search.replace(/^\d{8}:/, '')
    const tail = /^[A-Z]\d+:(.+)$/.exec(rest)?.[1] ?? rest.replace(/^\d+/, '')
    if (tail.length === 6 || tail.length === 8) {
      vote(dep, tail.slice(0, tail.length / 2))
      vote(arr, tail.slice(tail.length / 2))
    } else if (tail.length === 7) unclear.push({ dep, arr, tail })
  }
  const clear = new Map([...votes].map(([id, counts]) => [id, new Set(counts.keys())]))
  for (const { dep, arr, tail } of unclear) {
    const score = (at: number) => {
      const [a, b] = [tail.slice(0, at), tail.slice(at)]
      return (clear.get(dep)?.has(a) ? 4 : 0) + (clear.get(arr)?.has(b) ? 4 : 0) + (known(a) ? 1 : 0) + (known(b) ? 1 : 0)
    }
    const at = score(4) > score(3) ? 4 : 3
    vote(dep, tail.slice(0, at))
    vote(arr, tail.slice(at))
  }
  return new Map([...votes].map(([id, counts]) => [id, [...counts].sort((a, b) => b[1] - a[1])[0][0]]))
}

export function readPilotLog(data: unknown, { airports, ownName, knownNames: names }: Context): Logbook {
  const tables = new Map<string, { guid: string; meta: Meta }[]>()
  for (const r of data as { table?: unknown; guid?: unknown; meta?: unknown }[]) {
    if (typeof r?.table !== 'string' || typeof r.meta !== 'object' || !r.meta) continue
    const key = r.table.toLowerCase()
    tables.set(key, [...tables.get(key) ?? [], { guid: String(r.guid), meta: r.meta as Meta }])
  }
  const records = tables.get('flight') ?? []
  if (!records.length) throw new Error('No flights found in this file.')
  const text = (m: Meta | undefined, key: string) => String(m?.[key] ?? '').trim()
  const number = (m: Meta | undefined, key: string) => Math.max(0, Math.round(Number(m?.[key]) || 0))
  const code = (m: Meta | undefined, key: string) => text(m, key).toLowerCase()
  const index = (table: string, key: string) => new Map((tables.get(table) ?? []).map(r => [code(r.meta, key), r.meta]))

  const planes = index('aircraft', 'AircraftCode')
  const pilots = index('pilot', 'PilotCode')
  const isSim = (m: Meta) => number(planes.get(code(m, 'AircraftCode')), 'DeviceCode') === 2
  const fields = airfieldCodes(records.filter(r => !isSim(r.meta)).map(({ meta }) => ({
    dep: code(meta, 'DepCode'), arr: code(meta, 'ArrCode'), search: text(meta, 'FlightSearch'),
  })), airports)
  for (const [id, m] of index('airfield', 'AFCode')) {
    const own = text(m, 'AFICAO') || text(m, 'AFIATA')
    if (own) fields.set(id, own)
  }

  const known = knownNames(names)
  const unsure = new Set<string>()
  const person = (id: string) => {
    if (NOBODY.test(id)) return ''
    if (id === SELF) return ownName || 'Self'
    const raw = text(pilots.get(id), 'PilotName')
    const name = personName(raw, true, known)
    if (raw.split(/\s+/).length > 2 && !known.has(nameKey(raw))) unsure.add(name)
    return name
  }

  const aircraft = new Map<string, Aircraft>()
  const entries = records.map(({ guid, meta: m }): Flight => {
    const plane = planes.get(code(m, 'AircraftCode'))
    const registration = cleanRegistration(text(plane, 'Reference'))
    const aircraftId = aircraftKey(registration)
    const sim = isSim(m)
    const variant = text(plane, 'SubModel')
    const next: Aircraft = {
      id: aircraftId, updatedAt: '', registration, manufacturer: capital(text(plane, 'Make')),
      type: [text(plane, 'Model'), variant].filter(Boolean).join(' '), icaoType: icaoType(text(plane, 'Model'), variant),
      fstd: sim,
    }
    if (aircraftId && !aircraft.get(aircraftId)?.icaoType) aircraft.set(aircraftId, next)
    const picus = number(m, 'minPICUS')
    const remarks = [text(m, 'Remarks'), text(m, 'Training')].filter(Boolean).join('\n')
    const base = {
      ...emptyFlight(), id: `pilotlog-${guid.toLowerCase()}`, date: text(m, 'DateUTC').slice(0, 10), aircraftId,
      remarks: picus && !/picus/i.test(remarks) ? ['PICUS', remarks].filter(Boolean).join('\n') : remarks,
    }
    if (sim) return { ...base, kind: 'fstd', total: number(m, 'minSFR') || number(m, 'minTOTAL') }

    const multiPilot = number(plane, 'Category') === 2
    const members = ['P1Code', 'P2Code', 'P3Code', 'P4Code'].map(key => person(code(m, key)))
    const positions = multiPilot ? ['CP ', 'FO ', '', ''] : ['', '', '', '']
    const planned = number(m, 'DepTimeSCHED') && number(m, 'ArrTimeSCHED')
    return {
      ...base,
      flightNumber: text(m, 'FlightNumber').toUpperCase().replace(/\s/g, ''),
      dep: airport(fields.get(code(m, 'DepCode')) ?? '', airports), off: clock(number(m, 'DepTimeUTC')),
      arr: airport(fields.get(code(m, 'ArrCode')) ?? '', airports), on: clock(number(m, 'ArrTimeUTC')),
      ...(planned && { scheduled: { off: clock(number(m, 'DepTimeSCHED')), on: clock(number(m, 'ArrTimeSCHED')) } }),
      operation: multiPilot ? 'MP' : number(plane, 'Power') === 1 ? 'SP_SE' : 'SP_ME',
      total: number(m, 'minTOTAL'), picName: members[0],
      crew: members.map((name, i) => name && positions[i] + name).filter(Boolean).join('\n'),
      pf: m.PF === true, takeoffsDay: number(m, 'ToDay'), takeoffsNight: number(m, 'ToNight'), movementsManual: true,
      landingsDay: number(m, 'LdgDay'), landingsNight: number(m, 'LdgNight'),
      night: number(m, 'minNIGHT'), nightManual: true, ifr: number(m, 'minIFR'),
      // PICUS zählt als Co-pilot, mit Vermerk.
      pic: number(m, 'minPIC'), copilot: number(m, 'minCOP') + picus, ...(picus && { picus }),
      dual: number(m, 'minDUAL'), instructor: number(m, 'minINSTR'),
    }
  })
  const warnings = unsure.size ? [`Please check the order of these names: ${[...unsure].join(', ')}.`] : []
  return collect(entries, airports, aircraft, warnings, [])
}

// ---------- CSV und Excel ----------

/** Spaltennamen, verglichen ohne Groß- und Kleinschreibung und Sonderzeichen. */
const columns = {
  date: ['date', 'pilotlogdate', 'dateutc', 'flightdate', 'datum'],
  flightNumber: ['flightnumber', 'flightno', 'flight', 'flugnummer'],
  dep: ['dep', 'afdep', 'from', 'departure', 'departureplace', 'departureairport', 'origin', 'von'],
  arr: ['arr', 'afarr', 'to', 'arrival', 'arrivalplace', 'arrivalairport', 'destination', 'nach'],
  off: ['off', 'timedep', 'deptime', 'departuretime', 'offblock', 'blockoff', 'timeout', 'out'],
  on: ['on', 'timearr', 'arrtime', 'arrivaltime', 'onblock', 'blockon', 'timein', 'in'],
  scheduledOff: ['timedepsch', 'std', 'scheduledoffblock', 'scheduleddeparture'],
  scheduledOn: ['timearrsch', 'sta', 'scheduledonblock', 'scheduledarrival'],
  registration: ['registration', 'acreg', 'aircraftregistration', 'aircraftid', 'reg', 'tailnumber', 'kennung'],
  model: ['type', 'acmodel', 'model', 'aircrafttype', 'typecode', 'muster'],
  variant: ['variant', 'acvariant'],
  manufacturer: ['manufacturer', 'acmake', 'make', 'hersteller'],
  simulator: ['simulator', 'acissim', 'issim', 'fstd'],
  session: ['timetotalsim', 'sessiontime', 'fstdtime', 'simulatortime', 'simulatedflight'],
  multiPilot: ['multipilot', 'acismp'],
  total: ['total', 'timetotal', 'totaltime', 'blocktime', 'gesamt'],
  pic: ['pic', 'timepic', 'pictime'],
  picus: ['picus', 'timepicus'],
  copilot: ['copilot', 'timesic', 'sic', 'copilottime'],
  dual: ['dual', 'timedual', 'dualreceived'],
  instructor: ['instructor', 'timeinstructor', 'dualgiven', 'cfi'],
  night: ['night', 'timenight', 'nighttime', 'nacht'],
  ifr: ['ifr', 'timeifr', 'ifrtime'],
  pf: ['pf', 'pilotflying'],
  takeoffsDay: ['takeoffsday', 'today', 'daytakeoffs'],
  takeoffsNight: ['takeoffsnight', 'tonight', 'nighttakeoffs'],
  landingsDay: ['landingsday', 'ldgday', 'daylandings', 'daylandingsfullstop'],
  landingsNight: ['landingsnight', 'ldgnight', 'nightlandings', 'nightlandingsfullstop'],
  picName: ['picname', 'nameofpic', 'pilot1name', 'namepic', 'captain'],
  crew2: ['pilot2name', 'copilotname'], crew3: ['pilot3name'], crew4: ['pilot4name'],
  remarks: ['remarks', 'comments', 'pilotcomments', 'notes', 'bemerkungen'],
} satisfies Record<string, string[]>
type Column = keyof typeof columns

const plain = (header: string) => header.toLowerCase().replace(/[^a-z0-9]/g, '')
const isNumber = (value: string) => /^\d+([.,]\d+)?(e-?\d+)?$/i.test(value)
const toNumber = (value: string) => Number(value.replace(',', '.'))

/** Uhrzeit als „8:15“, „0815“, mit Datum davor oder als Tagesbruchteil aus Excel. */
function readClock(value: string) {
  const m = /(?:^|[ T])(\d{1,2}):(\d\d)(?::\d\d)?(?:\.\d+)?Z?$/.exec(value) ?? /^(\d\d)(\d\d)$/.exec(value)
  if (m) return Number(m[1]) < 24 && Number(m[2]) < 60 ? clock(Number(m[1]) * 60 + Number(m[2])) : ''
  return isNumber(value) && /[.,e]/i.test(value) ? clock((toNumber(value) % 1) * 1440) : value === '0' ? '00:00' : ''
}

/** Dauer als „1:30“ oder als Dezimalzahl. In Excel ist eine Uhrzeit ein Tagesbruchteil, in CSV sind es Stunden. */
function readDuration(value: string, excelTimes: boolean) {
  const m = /^(\d+):(\d\d)(?::\d\d)?$/.exec(value)
  if (m) return Number(m[1]) * 60 + Number(m[2])
  return isNumber(value) ? Math.round(toNumber(value) * (excelTimes ? 1440 : 60)) : 0
}

export function readTable(rows: string[][], excel: boolean, { airports, ownName, knownNames: names }: Context): Logbook {
  const find = (row: string[]) => {
    const headers = row.map(plain)
    return Object.fromEntries(Object.entries(columns).map(([key, aliases]) =>
      [key, aliases.map(a => headers.indexOf(a)).find(i => i >= 0) ?? -1])) as Record<Column, number>
  }
  // Über der Kopfzeile können Titelzeilen stehen.
  const head = rows.slice(0, 20).findIndex(row => { const c = find(row); return c.date >= 0 && (c.registration >= 0 || c.dep >= 0) })
  if (head < 0) throw new Error('No column names recognised. The table needs at least Date, From, To, Off-block, On-block and Registration.')
  const at = find(rows[head])
  const body = rows.slice(head + 1).filter(row => row.some(c => c.trim()))
  const get = (row: string[], key: Column) => (at[key] < 0 ? '' : row[at[key]] ?? '').trim()

  const warnings: string[] = []
  const parts = body.map(row => /^(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d\d)\b/.exec(get(row, 'date')))
  const monthFirst = parts.some(p => p && Number(p[2]) > 12) && !parts.some(p => p && Number(p[1]) > 12)
  const slashes = parts.some(p => p?.[0].includes('/'))
  if (slashes && !monthFirst && !parts.some(p => p && Number(p[1]) > 12))
    warnings.push('Dates were read as day/month/year. Please check.')
  const day = (row: string[], i: number) => {
    const value = get(row, 'date')
    const p = parts[i]
    if (p) return `${p[3].length === 2 ? '20' + p[3] : p[3]}-${p[monthFirst ? 1 : 2].padStart(2, '0')}-${p[monthFirst ? 2 : 1].padStart(2, '0')}`
    if (excel && isNumber(value)) return new Date((Math.floor(toNumber(value)) - 25569) * 86_400_000).toISOString().slice(0, 10)
    return /^\d{4}-\d\d-\d\d/.exec(value)?.[0] ?? ''
  }
  // Excel speichert Dauern als Bruchteil eines Tages, manche Dateien enthalten aber Dezimalstunden. Der Vergleich mit den Blockzeiten entscheidet.
  const excelTimes = excel && (() => {
    let votes = 0
    for (const row of body) {
      const value = get(row, 'total') || get(row, 'pic') || get(row, 'copilot') || get(row, 'dual')
      const block = blockTime(readClock(get(row, 'off')), readClock(get(row, 'on')))
      if (!isNumber(value) || !block) continue
      votes += Math.abs(toNumber(value) * 1440 - block) < Math.abs(toNumber(value) * 60 - block) ? 1 : -1
    }
    return votes >= 0
  })()

  const known = knownNames(names)
  const person = (name: string) => !name ? '' : /^self$/i.test(name) ? ownName || 'Self' : personName(name, false, known)
  const yes = (value: string) => /^(1|true|yes|y|x|ja)$/i.test(value)
  const aircraft = new Map<string, Aircraft>()
  const seen = new Map<string, number>()
  let differing = 0

  const entries = body.map((row, i): Flight => {
    const duration = (key: Column) => readDuration(get(row, key), excelTimes)
    const count = (key: Column) => Math.max(0, Math.trunc(toNumber(get(row, key)) || 0))
    const registration = cleanRegistration(get(row, 'registration'))
    const aircraftId = aircraftKey(registration)
    const session = duration('session')
    const sim = yes(get(row, 'simulator')) || looksLikeFstd(registration) || (session > 0 && !get(row, 'dep'))
    const type = icaoType(get(row, 'model'), get(row, 'variant'))
    if (aircraftId && !aircraft.get(aircraftId)?.icaoType) aircraft.set(aircraftId, {
      id: aircraftId, updatedAt: '', registration, manufacturer: capital(get(row, 'manufacturer')),
      type: [get(row, 'model'), get(row, 'variant')].filter(Boolean).join(' '), icaoType: type, fstd: sim,
    })
    const date = day(row, i)
    const off = readClock(get(row, 'off'))
    const on = readClock(get(row, 'on'))
    const dep = airport(get(row, 'dep'), airports)
    const arr = airport(get(row, 'arr'), airports)
    // Gleicher Inhalt ergibt bei jedem Import die gleiche id.
    const key = ['table', date, off, sim ? aircraftId : `${dep}-${arr}`].join('-')
    seen.set(key, (seen.get(key) ?? 0) + 1)
    const id = seen.get(key) === 1 ? key : `${key}-${seen.get(key)}`
    const picus = duration('picus')
    const remarks = get(row, 'remarks')
    const base = { ...emptyFlight(), id, date, aircraftId,
      remarks: picus && !/picus/i.test(remarks) ? ['PICUS', remarks].filter(Boolean).join('\n') : remarks }
    if (sim) return { ...base, kind: 'fstd', total: session || duration('total') || (blockTime(off, on) ?? 0) }

    const total = blockTime(off, on) ?? 0
    const stated = duration('total')
    if (stated && total && Math.abs(stated - total) > 6) differing++
    const members = (['picName', 'crew2', 'crew3', 'crew4'] as const).map(c => person(get(row, c)))
    const copilot = duration('copilot') + picus
    const multiPilot = yes(get(row, 'multiPilot')) || copilot > 0 || /^(A[1-3]\d|B7)/.test(type)
    const nightGiven = at.night >= 0
    const scheduled = { off: readClock(get(row, 'scheduledOff')), on: readClock(get(row, 'scheduledOn')) }
    return {
      ...base, flightNumber: get(row, 'flightNumber').toUpperCase().replace(/\s/g, ''), dep, off, arr, on,
      ...(scheduled.off && scheduled.on && { scheduled }),
      operation: multiPilot ? 'MP' : 'SP_SE', total, picName: members[0],
      crew: members.slice(1).some(Boolean) ? members.filter(Boolean).join('\n') : '',
      ...(at.pf >= 0 && { pf: yes(get(row, 'pf')) }),
      ...((at.takeoffsDay >= 0 || at.takeoffsNight >= 0) && { takeoffsDay: count('takeoffsDay'), takeoffsNight: count('takeoffsNight') }),
      movementsManual: true, ...(picus && { picus }),
      landingsDay: count('landingsDay'), landingsNight: count('landingsNight'),
      night: duration('night'), ...(nightGiven && { nightManual: true }), ifr: duration('ifr'),
      // Dezimalstunden sind auf 6 Minuten gerundet und dürfen die Blockzeit nicht knapp überschreiten.
      ...Object.fromEntries(Object.entries({
        pic: duration('pic'), copilot, dual: duration('dual'), instructor: duration('instructor'),
      }).map(([role, value]) => [role, Math.abs(value - total) <= 6 && value ? total : value])),
    }
  })
  if (differing) warnings.push(`In ${differing} rows the total time differs from off-block to on-block. The block times are used.`)
  // Spalten, in denen nur Nullen stehen, sind ohne Belang.
  const read = new Set<number>(Object.values(at))
  const unread = rows[head].flatMap((name, i) =>
    !read.has(i) && body.some(row => !/^[0:.,\s]*$/.test(row[i] ?? '')) ? [name.trim() || `Column ${i + 1} (no name)`] : [])
  return { ...collect(entries, airports, aircraft, warnings, []), unread: [...new Set(unread)] }
}

// ---------- Datei und Speichern ----------

const loadError = 'This file cannot be read. Please choose a JSON, Excel (.xlsx) or CSV file.'

export async function readLogbook(data: Uint8Array<ArrayBuffer>, context: Context): Promise<Logbook> {
  if (data[0] === 0x50 && data[1] === 0x4b) {
    const files = await unzip(data)
    if (files.has('xl/workbook.xml')) return readTable(readXlsx(files), true, context)
    // ZIP mit einer Exportdatei, wie PilotLog sie liefert.
    const name = [...files.keys()].find(n => /\.(json|csv|xlsx)$/i.test(n) && !/(^|\/)(\.|__MACOSX)/.test(n))
    if (!name) throw new Error('No JSON, Excel or CSV file found in this ZIP file.')
    return readLogbook(files.get(name)!, context)
  }
  if (data[0] === 0xd0 && data[1] === 0xcf) throw new Error('Please save this Excel file as .xlsx first.')
  const text = decode(data).replace(/^\uFEFF/, '')
  if (/^\s*[[{]/.test(text)) {
    let json: unknown
    try { json = JSON.parse(text) } catch { throw new Error(loadError) }
    if ((json as { app?: unknown })?.app === 'flugbuch') throw new Error('This is a backup of this app. Please use “Import backup”.')
    if (!Array.isArray(json)) throw new Error('This JSON file is not a PilotLog export.')
    return readPilotLog(json, context)
  }
  return readTable(readCsv(text), false, context)
}

const start = (f: Flight) => Date.parse(`${f.date}T${f.off}:00Z`)

/** Gleicher Flug: gleiche Strecke und überschneidende Zeiten oder am selben Tag die gleiche Flugnummer. */
export function sameFlight(a: Flight, b: Flight) {
  if (a.kind !== b.kind || a.kind === 'duty') return false
  if (a.kind === 'fstd') return a.date === b.date && a.aircraftId === b.aircraftId && a.total === b.total
  if (a.dep !== b.dep || a.arr !== b.arr) return false
  if (a.flightNumber && a.flightNumber === b.flightNumber && a.date === b.date) return true
  const end = (f: Flight) => start(f) + (blockTime(f.off, f.on) ?? 0) * 60_000
  return start(a) < end(b) && start(b) < end(a)
}

export interface Preview extends Logbook {
  found: number
  existing: number // schon im Flugbuch, davon `drafts` unbestätigt aus dem Kalender
  drafts: number
  additions: Flight[] // vorhandene Flüge, denen nur PF/PM und Starts fehlen
}

/** Liest die Datei und lässt Einträge weg, die es im Flugbuch schon gibt. Speichert noch nichts. */
export async function previewImport(data: Uint8Array<ArrayBuffer>): Promise<Preview> {
  const stored = await db.flights.toArray()
  const book = await readLogbook(data, {
    airports: await loadAirports(),
    ownName: (await db.defaults.get('defaults'))?.ownName?.trim() ?? '',
    knownNames: [...new Set(stored.filter(f => !f.deleted).flatMap(f => crewMembers(f).map(m => m.name)))],
  })
  const ids = new Set(stored.map(f => f.id))
  const live = stored.filter(f => !f.deleted && f.date)
  let drafts = 0
  const byId = new Map(book.flights.map(f => [f.id, f]))
  const additions = live.flatMap(old => {
    const { pf, takeoffsDay, takeoffsNight } = byId.get(old.id) ?? {}
    return old.kind !== 'flight' || old.draft || old.takeoffsDay !== undefined || takeoffsDay === undefined ? []
      : [{ ...old, pf: old.pf ?? pf, takeoffsDay, takeoffsNight, movementsManual: true }]
  })
  const flights = book.flights.filter(f => {
    if (ids.has(f.id)) return false
    const match = live.find(e => sameFlight(e, f))
    if (match?.draft) drafts++
    return !match
  })
  return { ...book, flights, found: book.flights.length, existing: book.flights.length - flights.length, drafts, additions }
}

/** Speichert die Vorschau. Vorhandene Flüge erhalten nur fehlende Starts, Flugzeuge bleiben unverändert. */
export async function saveImport({ flights, aircraft, additions }: Preview) {
  const updatedAt = new Date().toISOString()
  const used = new Set(flights.map(f => f.aircraftId))
  await db.transaction('rw', db.flights, db.aircraft, async () => {
    for (const a of aircraft) {
      const old = await db.aircraft.get(a.id)
      if (used.has(a.id) && (!old || old.deleted)) await db.aircraft.put({ ...a, updatedAt })
    }
    for (const { id, pf, takeoffsDay, takeoffsNight, movementsManual } of additions)
      await db.flights.update(id, { pf, takeoffsDay, takeoffsNight, movementsManual, updatedAt })
    await db.flights.bulkAdd(flights.map(f => ({ ...f, updatedAt })))
  })
  return flights.length
}
