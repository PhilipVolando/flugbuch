import { blockTime, type Flight } from './model'
import { zoneOf, type Airports } from './night'

/*
 * Grenzen nach Verordnung (EU) Nr. 965/2012, Teilabschnitt FTL, für nicht verstärkte Besatzungen:
 * ORO.FTL.205 (b) höchste tägliche FDP, ORO.FTL.210 (a) Dienstzeit und (b) Flugzeit, ORO.FTL.235 (a)/(b) Mindestruhe,
 * ORO.FTL.225 und CS FTL.1.225 Standby.
 * Nicht enthalten: Verlängerungen, geteilter Dienst, Kommandantenentscheidung, Zeitzonenruhe, 36-Stunden-Ruhe,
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
  requiredRest: number // Mindestruhe nach diesem Dienst
  actualRest?: number // Ruhe bis zum nächsten Dienst
}

export interface DutyOptions { homeBase?: string; postFlight: number; airports?: Airports; now?: number }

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
  const add = (duty: Omit<Duty, 'requiredRest'>) => {
    const last = duties.at(-1)
    // Standby endet, sobald der Dienst angetreten wird (CS FTL.1.225 (b)).
    if (last && isStandby(last) && !isStandby(duty) && duty.start <= last.end) {
      last.end = duty.start
      duty.calledFrom = last
    }
    duties.push({ ...duty, requiredRest: 0 })
  }
  const sorted = entries.filter(f => f.date && f.off && f.on).map(f => {
    const off = time(f.date, f.off)
    let report = f.kind === 'flight' && f.report ? time(f.date, f.report) : undefined
    if (report !== undefined && report > off) report -= DAY
    return { f, off, on: off + (blockTime(f.off, f.on) ?? 0) * MINUTE, report }
  }).sort((a, b) => (a.report ?? a.off) - (b.report ?? b.off))
  let lastOn = 0
  for (const { f, off, on, report } of sorted) {
    const last = duties.at(-1)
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
    if (last?.flights.length && (report === undefined ? off - lastOn < 10 * HOUR : report < lastOn)) {
      last.flights.push(f)
      last.entries.push(f)
      last.planned ||= planned
      last.end = end
    } else add({ kind: 'flight', start: report ?? off, end, planned, entries: [f], flights: [f], reportMissing: report === undefined })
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
 * CS FTL.1.225: Abruf aus dem Standby kürzt die FDP um die Zeit über 6 h, am Flughafen über 4 h (zusammen höchstens 16 h).
 * Dass 23 bis 7 Uhr vor dem Anruf nicht zählt, bleibt außen vor, weil der Anruf nicht erfasst wird. Das Ergebnis ist
 * dann strenger als nötig.
 */
export function afterStandby(max: number, standby?: Pick<Duty, 'kind' | 'start' | 'end'>) {
  if (!standby) return max
  const minutes = (standby.end - standby.start) / MINUTE
  return standby.kind === 'airport'
    ? Math.min(max - Math.max(0, minutes - 240), 960 - minutes)
    : max - Math.max(0, minutes - 360)
}

function addFdp(duties: Duty[], { homeBase, airports }: DutyOptions) {
  let zone = zoneOf(homeBase, airports)
  let since: number | undefined
  for (const duty of duties) {
    if (duty.kind !== 'flight') continue
    const last = duty.flights.at(-1)!
    const lastOff = time(last.date, last.off)
    duty.fdp = (lastOff - duty.start) / MINUTE + (blockTime(last.off, last.on) ?? 0)
    duty.fdpEnd = duty.start + duty.fdp * MINUTE
    const local = zoneOf(duty.flights[0].dep, airports)
    if (!local) continue
    zone ??= local
    since ??= duty.start
    const clock = (z: string) => ((((duty.start / MINUTE + utcOffset(z, duty.start)) % 1440) + 1440) % 1440)
    let difference = Math.abs(utcOffset(zone, duty.start) - utcOffset(local, duty.start))
    if (difference > 720) difference = 1440 - difference
    const state = difference <= 120 ? 'home' : acclimatisation(difference, (duty.start - since) / HOUR)
    if (state === 'home') since = duty.start
    if (state === 'D') { zone = local; since = duty.start }
    const sectors = duty.flights.length
    const max = state === 'X' ? maxFdpUnknown(sectors) : maxFdpAcclimatised(clock(state === 'B' ? zone : local), sectors)
    duty.maxFdp = afterStandby(max, duty.calledFrom)
  }
}

// ---------- Ruhezeit ----------

/** Anteil an der Dienstzeit: Standby außerhalb des Flughafens zählt zu 25 %. */
const share = (d: Duty) => d.kind === 'standby' ? 0.25 : 1

/** Mindestruhe nach jedem Dienst: so lang wie der Dienst, zu Hause mindestens 12 h, auswärts 10 h. */
function addRest(duties: Duty[], { homeBase }: DutyOptions) {
  let place = homeBase
  duties.forEach((duty, i) => {
    place = duty.flights.at(-1)?.arr ?? place
    const away = Boolean(homeBase && place !== homeBase)
    const counted = [duty, duty.calledFrom].reduce((n, d) => n + (d ? ((d.end - d.start) / MINUTE) * share(d) : 0), 0)
    duty.requiredRest = Math.max(counted, away ? 600 : 720)
    const next = duties[i + 1]
    if (next && next.calledFrom !== duty) duty.actualRest = Math.max(0, (next.start - duty.end) / MINUTE)
  })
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
