import { blockTime, type Flight } from './model'
import { zoneOf, type Airports } from './night'

/*
 * Grenzen nach Verordnung (EU) Nr. 965/2012, Teilabschnitt FTL, für nicht verstärkte Besatzungen:
 * ORO.FTL.205 (b) höchste tägliche FDP, ORO.FTL.210 (a) Dienstzeit und (b) Flugzeit, ORO.FTL.235 (a)/(b) Mindestruhe.
 * Nicht enthalten: Verlängerungen, geteilter Dienst, Kommandantenentscheidung, Zeitzonenruhe, 36-Stunden-Ruhe.
 * Kumulative Zeiträume zählen in UTC-Tagen.
 */
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const toDate = (day: number) => new Date(day * DAY).toISOString().slice(0, 10)
const time = (date: string, clock: string) => Date.parse(`${date}T${clock}:00Z`)

// ---------- Dienste ----------

export interface Duty {
  kind: 'flight' | 'ground' | 'standby'
  start: number
  end: number // einschließlich Dienst nach dem Flug
  planned: boolean
  flights: Flight[]
  entry: Flight
  reportMissing: boolean
  fdp?: number // Minuten
  maxFdp?: number
  rest?: number // Ruhe vor diesem Dienst
  minRest?: number
}

export interface DutyOptions { homeBase?: string; postFlight: number; airports?: Airports }

/** Bildet aus den Einträgen Dienste. Flüge ohne eigenen Check-in gehören zum vorigen, wenn weniger als 10 h dazwischen liegen. */
export function buildDuties(entries: Flight[], options: DutyOptions): Duty[] {
  const duties: Duty[] = []
  const sorted = entries.filter(f => f.date && f.off && f.on)
    .map(f => ({ f, off: time(f.date, f.off), on: time(f.date, f.off) + (blockTime(f.off, f.on) ?? 0) * MINUTE }))
    .sort((a, b) => a.off - b.off)
  let lastOn = 0
  for (const { f, off, on } of sorted) {
    const planned = Boolean(f.draft)
    if (f.kind !== 'flight') {
      const kind = f.kind === 'duty' && f.dutyType === 'standby' ? 'standby' : 'ground'
      duties.push({ kind, start: off, end: on, planned, flights: [], entry: f, reportMissing: false })
      continue
    }
    let report = f.report ? time(f.date, f.report) : undefined
    if (report !== undefined && report > off) report -= DAY
    const last = duties.at(-1)
    if (last?.flights.length && (report === undefined ? off - lastOn < 10 * HOUR : report < lastOn)) {
      last.flights.push(f)
      last.planned ||= planned
      last.end = on + options.postFlight * MINUTE
    } else {
      duties.push({
        kind: 'flight', start: report ?? off, end: on + options.postFlight * MINUTE, planned,
        flights: [f], entry: f, reportMissing: report === undefined,
      })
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

function addFdp(duties: Duty[], { homeBase, airports }: DutyOptions) {
  let zone = zoneOf(homeBase, airports)
  let since: number | undefined
  for (const duty of duties) {
    if (duty.kind !== 'flight') continue
    const last = duty.flights.at(-1)!
    const lastOff = time(last.date, last.off)
    duty.fdp = (lastOff - duty.start) / MINUTE + (blockTime(last.off, last.on) ?? 0)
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
    duty.maxFdp = state === 'X' ? maxFdpUnknown(sectors) : maxFdpAcclimatised(clock(state === 'B' ? zone : local), sectors)
  }
}

// ---------- Ruhezeit ----------

function addRest(duties: Duty[], { homeBase }: DutyOptions) {
  let previous: Duty | undefined
  for (const duty of duties) {
    if (duty.kind === 'standby') continue
    if (previous) {
      const place = previous.flights.at(-1)?.arr
      const away = Boolean(homeBase && place && place !== homeBase)
      duty.rest = Math.max(0, (duty.start - previous.end) / MINUTE)
      duty.minRest = Math.max((previous.end - previous.start) / MINUTE, away ? 600 : 720)
    }
    previous = duty
  }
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

export interface LimitStatus {
  name: string
  limit: number
  done: number // bis heute, nur bestätigte Einträge
  peak: number // höchster Wert ab heute einschließlich geplanter Einträge
  peakDate: string
}

function evaluate(rules: Rule[], parts: Part[], today: string): LimitStatus[] {
  const now = time(today, '00:00') / DAY
  const ends = [now, ...new Set(parts.filter(p => p.day > now).map(p => p.day))].sort((a, b) => a - b)
  return rules.map(({ name, limit, inWindow }) => {
    const sum = (end: number, planned: boolean) => Math.round(
      parts.reduce((n, p) => n + ((planned || !p.planned) && inWindow(p.day, end) ? p.minutes : 0), 0))
    let peak = -1
    let peakDay = now
    for (const day of ends) {
      const value = sum(day, true)
      if (value > peak) { peak = value; peakDay = day }
    }
    return { name, limit, done: sum(now, false), peak, peakDate: toDate(peakDay) }
  })
}

export const flightTimeLimits = (entries: Flight[], today: string) =>
  evaluate(flightRules, entries.filter(f => f.kind === 'flight' && f.off).flatMap(f => {
    const start = time(f.date, f.off)
    return split(start, start + (f.draft ? blockTime(f.off, f.on) ?? 0 : f.total) * MINUTE, Boolean(f.draft))
  }), today)

export const dutyLimits = (duties: Duty[], today: string) =>
  evaluate(dutyRules, duties.flatMap(d => split(d.start, d.end, d.planned, d.kind === 'standby' ? 0.25 : 1)), today)
