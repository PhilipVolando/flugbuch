import { blockTime, type Flight } from './model'

/*
 * Flugzeitgrenzen nach ORO.FTL.210 Buchst. b der Verordnung (EU) Nr. 965/2012:
 * 100 h in 28 aufeinanderfolgenden Tagen, 900 h je Kalenderjahr, 1000 h in 12 aufeinanderfolgenden Kalendermonaten.
 * Tage in UTC. Dienstzeiten (Buchst. a), FDP und Ruhezeiten sind nicht enthalten.
 */
const DAY = 86_400_000
const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY
const toDate = (day: number) => new Date(day * DAY).toISOString().slice(0, 10)
const monthNumber = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1

interface Part { day: number; minutes: number; planned: boolean }

/** Verteilt die Blockzeit auf die UTC-Tage. */
function split(f: Flight): Part[] {
  const total = f.draft ? blockTime(f.off, f.on) ?? 0 : f.total
  const [h, m] = f.off.split(':').map(Number)
  const first = Math.min(total, 1440 - (h * 60 + m))
  const day = dayNumber(f.date)
  const planned = Boolean(f.draft)
  return [{ day, minutes: first, planned }, { day: day + 1, minutes: total - first, planned }].filter(p => p.minutes > 0)
}

const rules: { name: string; limit: number; inWindow: (day: number, end: number) => boolean }[] = [
  { name: '28 aufeinanderfolgende Tage', limit: 100 * 60, inWindow: (d, end) => d > end - 28 && d <= end },
  { name: 'Kalenderjahr', limit: 900 * 60,
    inWindow: (d, end) => d <= end && toDate(d).slice(0, 4) === toDate(end).slice(0, 4) },
  { name: '12 aufeinanderfolgende Kalendermonate', limit: 1000 * 60,
    inWindow: (d, end) => d <= end && monthNumber(toDate(d)) > monthNumber(toDate(end)) - 12 },
]

export interface LimitStatus {
  name: string
  limit: number
  flown: number // bis heute, nur bestätigte Flüge
  peak: number // höchster Wert ab heute einschließlich geplanter Flüge
  peakDate: string
}

export function flightTimeLimits(flights: Flight[], today: string): LimitStatus[] {
  const parts = flights.filter(f => f.kind === 'flight').flatMap(split)
  const now = dayNumber(today)
  const days = [now, ...new Set(parts.filter(p => p.day > now).map(p => p.day))]
  return rules.map(({ name, limit, inWindow }) => {
    const sum = (end: number, planned: boolean) =>
      parts.reduce((n, p) => n + ((planned || !p.planned) && inWindow(p.day, end) ? p.minutes : 0), 0)
    let peak = -1
    let peakDay = now
    for (const day of days) {
      const value = sum(day, true)
      if (value > peak) { peak = value; peakDay = day }
    }
    return { name, limit, flown: sum(now, false), peak, peakDate: toDate(peakDay) }
  })
}
