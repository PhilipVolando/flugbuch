import { blockTime, isPositioning, type Flight, type FtlRules, type ScheduleType, type Facility } from './model'
import { zoneOf, type Airports } from './night'

/*
 * Grenzen nach Verordnung (EU) Nr. 965/2012, Teilabschnitt FTL, und CS-FTL.1 für die Flugbesatzung:
 * ORO.FTL.205 (b) höchste tägliche FDP, ORO.FTL.210 (a) Dienstzeit und (b) Flugzeit, ORO.FTL.235 (a)/(b) Mindestruhe,
 * ORO.FTL.225 und CS FTL.1.225 Standby,
 * CS FTL.1.205 (c) verstärkte Besatzung, CS FTL.1.235 (b) Zeitzonen, ORO.FTL.205 (f) Kommandantenentscheidung.
 * CS FTL.1.205 (a) (1) Strecken bei aufeinanderfolgenden Nachtdiensten,
 * ORO.FTL.235 (d) wiederkehrende verlängerte Ruhe, CS FTL.1.235 (a) (2) deren Verlängerung auf 60 h.
 * Nicht enthalten: Verlängerung ohne Ruhe an Bord, geteilter Dienst, örtliche Nacht zwischen spätem und frühem Dienst,
 * höchstens 18 h wach bei Standby mit Abruf.
 * Kumulative Zeiträume zählen in UTC-Tagen.
 */
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const toDate = (day: number) => new Date(day * DAY).toISOString().slice(0, 10)
const time = (date: string, clock: string) => Date.parse(`${date}T${clock}:00Z`)

// ---------- Dienste ----------

export interface Duty {
  kind: 'flight' | 'ground' | 'airport' | 'standby'
  start: number
  end: number // einschließlich Dienst nach dem Flug
  planned: boolean
  entries: Flight[]
  flights: Flight[]
  reportMissing: boolean
  calledFrom?: Duty // Standby, aus dem dieser Dienst abgerufen wurde
  fdp?: number // Minuten
  fdpEnd?: number
  maxFdp?: number
  extraPilots: 0 | 1 | 2 // aus der Crew-Liste oder von Hand
  facility?: Facility // für diesen Dienst gewählt oder vom Flugzeugtyp
  inFlightRest: boolean // FDP mit Ruhe an Bord verlängert
  discretionMax?: number // höchste FDP mit Kommandantenentscheidung
  acclimatised?: 'B' | 'D' | 'X'
  reportLocal?: number // Referenzzeit in Minuten seit Mitternacht
  disruptive?: 'Night duty' | 'Early start' | 'Late finish'
  requiredRest: number // Mindestruhe nach diesem Dienst
  restBasis: string[] // Gründe, wenn mehr als die Grundregel gilt
  actualRest?: number // Ruhe bis zum nächsten Dienst
}

export interface DutyOptions { homeBase?: string; postFlight: number; reportBefore?: number; travelTime?: number; scheduleType?: ScheduleType; airports?: Airports; now?: number; facilityOf?: (f: Flight) => Facility | undefined }

/** Strecken eines Dienstes samt Positionierungen. Sie bestimmen, wo er beginnt und endet. */
export const legsOf = (d: Pick<Duty, 'entries'>) => d.entries.filter(f => (f.kind === 'flight' || isPositioning(f)) && f.dep && f.arr)

const isStandby = (d: Pick<Duty, 'kind'>) => d.kind === 'standby' || d.kind === 'airport'

/** Höchstdauer von Standby außerhalb des Flughafens in Minuten, CS FTL.1.225 (b). */
export const maxStandby = 16 * 60

/**
 * Bildet aus den Einträgen Dienste. Weniger als 10 h Pause ist keine Ruhezeit: Flüge ohne eigenen Check-in
 * und aufeinanderfolgende Bodendienste gehören dann zum vorigen Dienst.
 */
export function buildDuties(entries: Flight[], options: DutyOptions): Duty[] {
  const now = options.now ?? Date.now()
  const duties: Duty[] = []
  const add = (duty: Omit<Duty, 'requiredRest' | 'restBasis' | 'extraPilots' | 'inFlightRest'>) => {
    const last = duties.at(-1)
    // Standby endet, sobald der Dienst angetreten wird (CS FTL.1.225 (b)).
    if (last && isStandby(last) && !isStandby(duty) && duty.start <= last.end) {
      last.end = duty.start
      duty.calledFrom = last
    }
    duties.push({ ...duty, requiredRest: 0, restBasis: [], extraPilots: 0, inFlightRest: false })
  }
  const sorted = entries.filter(f => f.date && f.off && f.on).map(f => {
    const off = time(f.date, f.off)
    let report = (f.kind === 'flight' || isPositioning(f)) && f.report ? time(f.date, f.report) : undefined
    if (report !== undefined && report > off) report -= DAY
    return { f, off, on: off + (blockTime(f.off, f.on) ?? 0) * MINUTE, report }
  }).sort((a, b) => (a.report ?? a.off) - (b.report ?? b.off))
  let lastOn = 0
  for (const { f, off, on, report } of sorted) {
    const last = duties.at(-1)
    if (isPositioning(f)) {
      // Zählt ganz zum Dienst, aber nicht als Strecke. Ohne Ruhezeit dazwischen gehört sie zum Dienst davor (ORO.FTL.215).
      const start = report ?? off
      if (last && !isStandby(last) && start - last.end < 10 * HOUR) {
        last.entries.push(f)
        last.end = Math.max(last.end, on)
        last.planned ||= on > now
      } else add({ kind: 'ground', start, end: on, planned: on > now, entries: [f], flights: [], reportMissing: false })
      lastOn = on
      continue
    }
    if (f.kind !== 'flight') {
      // Dienste brauchen keine Bestätigung: Nach ihrem Ende zählen sie als geleistet.
      const planned = on > now
      const kind = f.kind === 'duty' && (f.dutyType === 'standby' || f.dutyType === 'airport') ? f.dutyType : 'ground'
      if (kind === 'ground' && last?.kind === 'ground' && off - last.end < 10 * HOUR) {
        last.entries.push(f)
        last.end = Math.max(last.end, on)
        last.planned ||= planned
      } else add({ kind, start: off, end: on, planned, entries: [f], flights: [], reportMissing: false })
      continue
    }
    const planned = Boolean(f.draft)
    const end = on + options.postFlight * MINUTE
    if (last?.kind === 'ground' && isPositioning(last.entries.at(-1)!) && (report ?? off) - last.end < 10 * HOUR) {
      // Erst positioniert, dann geflogen: ein Dienst, die FDP läuft ab seinem Beginn.
      last.kind = 'flight'
      const first = last.entries[0]
      if (isPositioning(first) && !first.report) { last.start -= (options.reportBefore ?? 0) * MINUTE; last.reportMissing = true }
      last.flights.push(f)
      last.entries.push(f)
      last.planned ||= planned
      last.end = end
    } else if (last?.flights.length && (report === undefined ? off - lastOn < 10 * HOUR : report < lastOn)) {
      last.flights.push(f)
      last.entries.push(f)
      last.planned ||= planned
      last.end = end
    } else {
      // Ohne Check-in gilt der eingestellte Vorlauf, aber nicht in einen Bodendienst hinein.
      const assumed = off - (options.reportBefore ?? 0) * MINUTE
      const start = report ?? (last && !isStandby(last) ? Math.min(off, Math.max(assumed, last.end)) : assumed)
      add({ kind: 'flight', start, end, planned, entries: [f], flights: [f], reportMissing: report === undefined })
    }
    lastOn = on
  }
  addFdp(duties, options)
  addRest(duties, options)
  return duties
}

// ---------- FDP ----------

const formatters = new Map<string, Intl.DateTimeFormat>()

/** Abweichung einer Zeitzone von UTC in Minuten. */
function utcOffset(zone: string, at: number) {
  let format = formatters.get(zone)
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
    })
    formatters.set(zone, format)
  }
  const p = Object.fromEntries(format.formatToParts(at).map(x => [x.type, Number(x.value)]))
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - at) / MINUTE)
}

/** Zeitunterschied in Minuten von `from` nach `to`, nach Osten positiv, höchstens 12 h. */
function timeDifference(from: string, to: string, at: number) {
  const d = utcOffset(to, at) - utcOffset(from, at)
  return d > 720 ? d - 1440 : d < -720 ? d + 1440 : d
}

/** ORO.FTL.205 (b), Tabelle 2. `start` ist die Referenzzeit in Minuten seit Mitternacht. */
export function maxFdpAcclimatised(start: number, sectors: number) {
  let max = 660
  if (start >= 300 && start < 360) max = 720 + 15 * Math.floor((start - 300) / 15)
  else if (start >= 360 && start < 810) max = 780
  else if (start >= 810 && start < 1020) max = 765 - 15 * Math.floor((start - 810) / 30)
  return Math.max(540, max - 30 * Math.max(0, sectors - 2))
}

/** ORO.FTL.205 (b), Tabelle 3: Akklimatisierung unbekannt. */
export const maxFdpUnknown = (sectors: number) => Math.max(540, 660 - 30 * Math.max(0, sectors - 2))

/** ORO.FTL.105 (1), Tabelle 1. B: Abflugzeitzone, D: örtliche Zeitzone, X: unbekannt. */
export function acclimatisation(differenceMinutes: number, elapsedHours: number): 'B' | 'D' | 'X' {
  if (elapsedHours < 48) return 'B'
  const unknownUntil = differenceMinutes < 240 ? 48 : differenceMinutes <= 360 ? 72 : differenceMinutes <= 540 ? 96 : 120
  return elapsedHours < unknownUntil ? 'X' : 'D'
}

/**
 * CS FTL.1.225: Abruf aus dem Standby kürzt die FDP um die Zeit über 6 h (8 h mit Ruhe an Bord), am Flughafen über 4 h (zusammen höchstens 16 h).
 * Dass 23 bis 7 Uhr vor dem Anruf nicht zählt, bleibt außen vor, weil der Anruf nicht erfasst wird. Das Ergebnis ist
 * dann strenger als nötig.
 */
export function afterStandby(max: number, standby?: Pick<Duty, 'kind' | 'start' | 'end'>, inFlightRest = false) {
  if (!standby) return max
  const minutes = (standby.end - standby.start) / MINUTE
  return standby.kind === 'airport'
    ? Math.min(max - Math.max(0, minutes - 240), 960 - minutes)
    : max - Math.max(0, minutes - (inFlightRest ? 480 : 360))
}

/** CS FTL.1.205 (c): höchste FDP mit Ruhe an Bord. Über 3 Strecken ist die Verlängerung nicht erlaubt. */
export function maxFdpInFlightRest(extraPilots: 1 | 2, facility: 1 | 2 | 3, sectors: number, longestSector: number) {
  if (sectors > 3) return undefined
  return (17 - facility + (extraPilots - 1) + (sectors <= 2 && longestSector > 540 ? 1 : 0)) * 60
}

/** ORO.FTL.205 (f): höchstens 2 h länger, mit verstärkter Besatzung 3 h. */
export const discretion = (augmented: boolean) => augmented ? 180 : 120

export const rulesOf = (d: Duty): FtlRules => d.flights[0]?.ftl ?? {}

const pilotPosition = /^(CP|FO|SFO|SO|SF|CR|RC|RP) /

/**
 * Zusätzliche Piloten laut Crew-Liste. Importierte Flugbücher nennen nur Piloten, aber ohne Position. Dort zählt
 * jeder Name ohne Position, sofern das Flugzeug einen Ruheplatz hat. Sonst sind Dritte meist Ausbilder oder Beobachter.
 */
function extraPilots(flights: Flight[], hasFacility: boolean): 0 | 1 | 2 {
  const count = Math.max(0, ...flights.map(f => {
    const lines = (f.crew ?? '').split('\n').map(l => l.trim()).filter(Boolean)
    const pilots = lines.filter(l => pilotPosition.test(l))
    if (!hasFacility || !/^(pilotlog|table)-/.test(f.id)) return pilots.length
    const unnamed = lines.filter(l => !/^[A-Z]{2,3} /.test(l)) // PU, ST usw. sind Kabine
    return new Set([...pilots.map(l => l.replace(pilotPosition, '')), ...unnamed].map(n => n.toLowerCase())).size
  }))
  return count >= 4 ? 2 : count === 3 ? 1 : 0
}

/**
 * ORO.FTL.105 (8) und (9): Dienst, der den Schlaf stört, nach der Zeitzone, an die der Körper gewöhnt ist.
 * Trifft mehreres zu, zählt der Dienst einmal.
 */
export function disruptiveKind(start: number, end: number, zone: string, type: ScheduleType): Duty['disruptive'] {
  const from = start / MINUTE + utcOffset(zone, start)
  const to = end / MINUTE + utcOffset(zone, end)
  for (let day = Math.floor(from / 1440) * 1440; day < to; day += 1440)
    if (from < day + 300 && to > day + 120) return 'Night duty'
  const [first, last] = [from % 1440, to % 1440]
  if (first >= 300 && first < (type === 'early' ? 360 : 420)) return 'Early start'
  if (last < 120 || (type === 'early' && last >= 1380)) return 'Late finish'
}

function addFdp(duties: Duty[], { homeBase, airports, scheduleType = 'early', facilityOf }: DutyOptions) {
  let zone = zoneOf(homeBase, airports)
  let unknown = false // Akklimatisierung nach dem letzten Flug unbekannt, dann gibt es keine Referenzzeit
  const mark = (duty: Duty) => {
    if (zone && !unknown) duty.disruptive = disruptiveKind(duty.start, duty.end, zone, scheduleType)
  }
  let since: number | undefined
  for (const duty of duties) {
    if (duty.kind !== 'flight') {
      if (duty.kind !== 'standby') mark(duty)
      continue
    }
    const last = duty.flights.at(-1)!
    const lastOff = time(last.date, last.off)
    duty.fdp = (lastOff - duty.start) / MINUTE + (blockTime(last.off, last.on) ?? 0)
    duty.fdpEnd = duty.start + duty.fdp * MINUTE
    const local = zoneOf((legsOf(duty)[0] ?? duty.flights[0]).dep, airports)
    if (!local) continue
    zone ??= local
    since ??= duty.start
    const clock = (z: string) => ((((duty.start / MINUTE + utcOffset(z, duty.start)) % 1440) + 1440) % 1440)
    const difference = Math.abs(timeDifference(zone, local, duty.start))
    const state = difference <= 120 ? 'home' : acclimatisation(difference, (duty.start - since) / HOUR)
    if (state === 'home') since = duty.start
    if (state === 'D') { zone = local; since = duty.start }
    unknown = state === 'X'
    mark(duty)
    const sectors = duty.flights.length
    duty.acclimatised = state === 'home' ? 'B' : state
    duty.reportLocal = clock(state === 'X' || state === 'D' ? local : zone)
    const basic = state === 'X' ? maxFdpUnknown(sectors) : maxFdpAcclimatised(duty.reportLocal, sectors)
    const rules = rulesOf(duty)
    duty.extraPilots = duty.flights[0].ftl ? rules.extraPilots ?? 0 : extraPilots(duty.flights, Boolean(facilityOf?.(duty.flights[0])))
    duty.facility = duty.extraPilots ? rules.facility ?? facilityOf?.(duty.flights[0]) : undefined
    const longest = Math.max(...duty.flights.map(f => blockTime(f.off, f.on) ?? 0))
    const extended = duty.extraPilots && duty.facility
      ? maxFdpInFlightRest(duty.extraPilots, duty.facility, sectors, longest) : undefined
    duty.inFlightRest = extended !== undefined && extended > basic
    duty.maxFdp = afterStandby(duty.inFlightRest ? extended! : basic, duty.calledFrom, duty.inFlightRest)
    duty.discretionMax = duty.maxFdp + discretion(duty.extraPilots > 0)
  }
}

// ---------- Ruhezeit ----------

/** Anteil an der Dienstzeit: Standby außerhalb des Flughafens zählt zu 25 %. */
const share = (d: Duty) => d.kind === 'standby' ? 0.25 : 1

/** CS FTL.1.235 (b) (3) (i): örtliche Nächte zu Hause nach einer Rotation ab 4 h Zeitunterschied. */
export function nightsAtHome(differenceMinutes: number, elapsedHours: number) {
  if (differenceMinutes < 240) return 0
  const column = elapsedHours < 48 ? 0 : elapsedHours < 72 ? 1 : elapsedHours < 96 ? 2 : 3
  return (differenceMinutes <= 360 ? [2, 2, 3, 3] : differenceMinutes <= 540 ? [2, 3, 3, 4] : [2, 3, 4, 5])[column]
}

/** Zeitpunkt, zu dem `count` örtliche Nächte erreicht sind: je 8 h zwischen 22 und 8 Uhr (ORO.FTL.105). */
export function afterLocalNights(from: number, count: number, zone: string) {
  const local = from + utcOffset(zone, from) * MINUTE
  let at = local
  for (let day = Math.floor(local / DAY) - 1, nights = 0; nights < count; day++) {
    const start = Math.max(local, day * DAY + 22 * HOUR)
    if (start > day * DAY + 24 * HOUR) continue
    at = start + 8 * HOUR
    nights++
  }
  const guess = at - utcOffset(zone, from) * MINUTE
  return at - utcOffset(zone, guess) * MINUTE
}

interface Rotation { start: number; difference: number } // difference: größter Zeitunterschied, nach Osten positiv

/** Rotationen von der Home base bis zur Rückkehr, abgelegt unter dem Dienst, mit dem sie enden. */
function rotations(duties: Duty[], homeBase: string, airports: Airports | undefined) {
  const home = zoneOf(homeBase, airports)
  const byLastDuty = new Map<Duty, Rotation>()
  let current: Rotation | undefined
  if (home)
    for (const duty of duties) {
      const legs = legsOf(duty)
      if (!legs.length) continue
      if (legs[0].dep === homeBase) current = { start: duty.start, difference: 0 }
      const place = legs[legs.length - 1].arr
      if (!current) continue
      if (place === homeBase) { byLastDuty.set(duty, current); current = undefined; continue }
      const zone = zoneOf(place, airports)
      const difference = zone ? timeDifference(home, zone, duty.end) : 0
      if (Math.abs(difference) > Math.abs(current.difference)) current.difference = difference
    }
  return { home, byLastDuty }
}

const hours = (minutes: number) => `${Math.round(minutes / 6) / 10} h`

/**
 * Mindestruhe nach jedem Dienst. Grundregel: so lang wie der Dienst, zu Hause mindestens 12 h, auswärts 10 h.
 * Dazu kommen Ruhe an Bord, Zeitunterschied und Kommandantenentscheidung.
 */
function addRest(duties: Duty[], { homeBase, airports, travelTime = 30 }: DutyOptions) {
  let place = homeBase
  const { home, byLastDuty } = rotations(duties, homeBase ?? '', airports)
  const trips = [...byLastDuty]
  duties.forEach((duty, i) => {
    place = legsOf(duty).at(-1)?.arr ?? place
    const away = Boolean(homeBase && place !== homeBase)
    const counted = [duty, duty.calledFrom].reduce((n, d) => n + (d ? ((d.end - d.start) / MINUTE) * share(d) : 0), 0)
    duty.requiredRest = Math.max(counted, away ? 600 : 720)
    const raise = (minutes: number, reason: string) => {
      if (minutes > duty.requiredRest) { duty.requiredRest = minutes; duty.restBasis = [reason] }
    }
    // GM1 ORO.FTL.235 (b): Weg über 30 min verlängert die 10 h um das Doppelte des Mehrwegs.
    if (away && travelTime > 30) raise(600 + 2 * (travelTime - 30), `10:00 plus travel time to the accommodation above 30 minutes.`)
    if (duty.inFlightRest) raise(840, 'At least 14:00 after in-flight rest.')
    const first = legsOf(duty)[0]
    if (away && first) {
      const [from, to] = [zoneOf(first.dep, airports), zoneOf(place, airports)]
      const difference = from && to ? Math.abs(timeDifference(from, to, duty.end)) : 0
      if (difference >= 240) raise(840, `At least 14:00 away from home base, ${hours(difference)} time difference.`)
    }
    const at = trips.findIndex(([last]) => last === duty)
    if (home && at >= 0) {
      const { start, difference } = trips[at][1]
      const next = trips[at + 1]?.[1]
      const nights = nightsAtHome(Math.abs(difference), (duty.end - start) / HOUR)
      // Wechsel der Richtung zwischen zwei Rotationen ab je 4 h (EASA FAQ 47651).
      const turn = next && difference * next.difference < 0 &&
        Math.min(Math.abs(difference), Math.abs(next.difference)) >= 240
      const count = turn ? Math.max(nights, 3) : nights
      if (count) raise((afterLocalNights(duty.end, count, home) - duty.end) / MINUTE,
        `${count} local nights at home base${turn && nights < 3 ? ' between eastward and westward rotations' : `, ${hours(Math.abs(difference))} time difference`}.`)
    }
    if (rulesOf(duty).reducedRest) { duty.requiredRest = 600; duty.restBasis = ['Reduced to 10:00 by commander’s discretion.'] }
    const following = duties[i + 1]
    if (following && following.calledFrom !== duty) duty.actualRest = Math.max(0, (following.start - duty.end) / MINUTE)
  })
}

// ---------- Verlängerte Ruhe, ORO.FTL.235 (d) ----------

/** Höchstens 168 h zwischen dem Ende einer verlängerten Ruhe und dem Beginn der nächsten. */
export const maxBetweenRecovery = 168 * 60

/** Dienste zwischen zwei verlängerten Ruhezeiten von mindestens 36 h mit 2 örtlichen Nächten. */
export interface RecoveryBlock {
  start: number // Ende der vorigen verlängerten Ruhe
  end: number // Beginn der nächsten
  last: Duty
  until?: number // Ende der nächsten, fehlt nach dem letzten bekannten Dienst
  disruptive: number // Nachtdienste, frühe Starts und späte Enden dazwischen
  minimum: number // Mindestdauer der nächsten in Minuten, 60 h ab 4 solchen Diensten
}

export function recoveryRest(duties: Duty[], { homeBase, airports, now = Date.now() }: Omit<DutyOptions, 'postFlight'>) {
  const blocks: RecoveryBlock[] = []
  const months = new Map<string, number>() // Ruhezeiten von 2 örtlichen Tagen je Monat
  let place = homeBase
  let start = duties[0]?.start
  let disruptive = 0
  duties.forEach((duty, i) => {
    place = legsOf(duty).at(-1)?.arr ?? place
    const zone = zoneOf(place, airports) ?? zoneOf(homeBase, airports) ?? 'UTC'
    const next = duties[i + 1]
    const from = duty.end
    if (duty.disruptive) disruptive++
    if (next && (next.start < from + 36 * HOUR || next.start < afterLocalNights(from, 2, zone))) return
    blocks.push({ start, end: from, last: duty, until: next?.start, disruptive, minimum: (disruptive >= 4 ? 60 : 36) * 60 })
    disruptive = 0
    start = next?.start
    // Örtliche Tage gehen von 0 bis 24 Uhr. Eine lange freie Zeit zählt je 2 Tage einmal.
    const until = next?.start ?? Math.max(now, from)
    const firstDay = Math.ceil((from + utcOffset(zone, from) * MINUTE) / DAY)
    const lastDay = Math.floor((until + utcOffset(zone, until) * MINUTE) / DAY)
    for (let day = firstDay; day + 2 <= lastDay; day += 2) {
      const month = toDate(day).slice(0, 7)
      months.set(month, (months.get(month) ?? 0) + 1)
    }
  })
  return { blocks, months }
}

// ---------- Aufeinanderfolgende Nachtdienste, CS FTL.1.205 (a) (1) ----------

/** Höchstens 4 Strecken je Dienst bei aufeinanderfolgenden Nachtdiensten. */
export const maxNightSectors = 4

/**
 * Nachtdienste, die direkt aufeinander folgen. Ein anderer Dienst oder eine verlängerte Ruhe dazwischen trennt sie
 * (EASA FAQ 47617). Standby zu Hause oder im Hotel trennt sie hier nicht, das ist die strengere Lesart.
 */
export function consecutiveNights(duties: Duty[], blocks: RecoveryBlock[]) {
  const beforeRecovery = new Set(blocks.map(b => b.last))
  const found = new Set<Duty>()
  let previous: Duty | undefined
  for (const duty of duties) {
    if (duty.kind !== 'standby') {
      const night = duty.disruptive === 'Night duty'
      if (night && previous) found.add(previous).add(duty)
      previous = night ? duty : undefined
    }
    if (beforeRecovery.has(duty)) previous = undefined
  }
  return found
}

// ---------- Kumulative Grenzen ----------

interface Part { day: number; minutes: number; planned: boolean }

/** Verteilt einen Zeitraum auf die UTC-Tage. */
function split(start: number, end: number, planned: boolean, weight = 1): Part[] {
  const parts: Part[] = []
  for (let at = start; at < end;) {
    const day = Math.floor(at / DAY)
    const until = Math.min(end, (day + 1) * DAY)
    parts.push({ day, minutes: ((until - at) / MINUTE) * weight, planned })
    at = until
  }
  return parts
}

const monthNumber = (day: number) => Number(toDate(day).slice(0, 4)) * 12 + Number(toDate(day).slice(5, 7))
type Rule = { name: string; limit: number; inWindow: (day: number, end: number) => boolean }
const days = (n: number, hours: number): Rule =>
  ({ name: `${n} consecutive days`, limit: hours * 60, inWindow: (d, end) => d > end - n && d <= end })

const flightRules: Rule[] = [
  days(28, 100),
  { name: 'Calendar year', limit: 900 * 60, inWindow: (d, end) => d <= end && toDate(d).slice(0, 4) === toDate(end).slice(0, 4) },
  { name: '12 consecutive calendar months', limit: 1000 * 60,
    inWindow: (d, end) => d <= end && monthNumber(d) > monthNumber(end) - 12 },
]
const dutyRules: Rule[] = [days(7, 60), days(14, 110), days(28, 190)]

export interface HistoryDay { date: string; minutes: number; planned: boolean }

export interface LimitStatus {
  name: string
  limit: number
  done: number // bis heute, nur bestätigte Einträge
  peak: number // höchster Wert ab heute einschließlich geplanter Einträge
  peakDate: string
  history: () => HistoryDay[]
}

/**
 * Wert der Grenze an jedem Tag: bis heute nur bestätigte Einträge, ab heute einschließlich geplanter.
 * Heute steht deshalb zweimal darin. Jedes Fenster endet am betrachteten Tag und wandert nur nach vorn.
 */
function historyOf({ inWindow }: Rule, parts: Part[], now: number): HistoryDay[] {
  const first = parts.reduce((n, p) => p.planned ? n : Math.min(n, p.day), now)
  const last = parts.reduce((n, p) => Math.max(n, p.day), now)
  const series = (from: number, to: number, planned: boolean) => {
    const perDay = new Map<number, number>()
    for (const p of parts) if (planned || !p.planned) perDay.set(p.day, (perDay.get(p.day) ?? 0) + p.minutes)
    const result: HistoryDay[] = []
    let sum = 0
    let start = parts.reduce((n, p) => Math.min(n, p.day), from)
    for (let day = start; day <= to; day++) {
      sum += perDay.get(day) ?? 0
      while (!inWindow(start, day)) sum -= perDay.get(start++) ?? 0
      if (day >= from) result.push({ date: toDate(day), minutes: Math.max(0, Math.round(sum)), planned })
    }
    return result
  }
  return [...series(first, now, false), ...series(now, last, true)]
}

function evaluate(rules: Rule[], parts: Part[], today: string): LimitStatus[] {
  const now = time(today, '00:00') / DAY
  const ends = [now, ...new Set(parts.filter(p => p.day > now).map(p => p.day))].sort((a, b) => a - b)
  return rules.map(rule => {
    const { name, limit, inWindow } = rule
    const sum = (end: number, planned: boolean) => Math.round(
      parts.reduce((n, p) => n + ((planned || !p.planned) && inWindow(p.day, end) ? p.minutes : 0), 0))
    let peak = -1
    let peakDay = now
    for (const day of ends) {
      const value = sum(day, true)
      if (value > peak) { peak = value; peakDay = day }
    }
    return { name, limit, done: sum(now, false), peak, peakDate: toDate(peakDay), history: () => historyOf(rule, parts, now) }
  })
}

export const flightTimeLimits = (entries: Flight[], today: string) =>
  evaluate(flightRules, entries.filter(f => f.kind === 'flight' && f.off).flatMap(f => {
    const start = time(f.date, f.off)
    return split(start, start + (f.draft ? blockTime(f.off, f.on) ?? 0 : f.total) * MINUTE, Boolean(f.draft))
  }), today)

export const dutyLimits = (duties: Duty[], today: string) =>
  evaluate(dutyRules, duties.flatMap(d => split(d.start, d.end, d.planned, share(d))), today)
