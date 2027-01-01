import { mealRate, type Rate } from './mealRates'
import { endOf, type Flight } from './model'
import { zoneOf, type Airports } from './night'
import type { Tour } from './autoExpenses'

/** `due` in Cent, `days` mit Anspruch, `missing`: Tage, für deren Ort oder Jahr kein amtlicher Satz vorliegt. */
export interface Allowances { due: number; days: number; missing: number }

const HOUR = 3_600_000
const time = (at: string) => Date.parse(`${at}Z`)
const nextDay = (date: string) => new Date(Date.parse(date) + 24 * HOUR).toISOString().slice(0, 10)
const isGermany = (icao: string) => /^E[DT]/.test(icao)

/**
 * Verpflegungspauschalen, die nach den Flügen eines Jahres zustehen (§ 9 Abs. 4a EStG, BMF-Schreiben zu den Auslandssätzen, R 9.6 Abs. 3 LStR).
 * Abwesend ist man vom ersten Off-Block bis zum letzten On-Block: Der Flughafen der Home Base gehört samt Flugzeug
 * zur ersten Tätigkeitsstätte (BFH VI R 4/25). Je Kalendertag zählt nur der höchste Betrag. Simulatortage zählen hier nicht.
 * `breakfast`: nach jeder Übernachtung fehlen 20 % des vollen Satzes.
 */
export function allowancesOf(tours: Tour[], year: number, airports: Airports, breakfast: boolean): Allowances {
  const best = new Map<string, number>()
  const missing = new Set<string>()
  const dateAt = (at: string, icao: string) => new Date(time(at)).toLocaleDateString('sv-SE', { timeZone: zoneOf(icao, airports) ?? 'UTC' })
  const add = (date: string, place: string, pick: keyof Rate, morning: boolean) => {
    if (!date.startsWith(`${year}-`)) return
    const rate = mealRate(place, date, airports.iata)
    if (!rate) return void missing.add(date)
    const amount = Math.max(0, rate[pick] - (breakfast && morning ? Math.round(rate.full / 5) : 0))
    best.set(date, Math.max(best.get(date) ?? 0, amount))
  }

  for (const { flights } of tours) {
    if (!flights.length || flights.some(f => !f.off || !f.on)) continue
    const start = (f: Flight) => `${f.date}T${f.off}`
    const home = flights[0].dep
    const last = flights[flights.length - 1]
    // Mehrere Umläufe am Tag: Die Zeit an der Home Base dazwischen ist keine Abwesenheit.
    let away = time(endOf(last)) - time(start(flights[0]))
    let slept = false
    flights.slice(1).forEach((f, i) => {
      const gap = time(start(f)) - time(endOf(flights[i]))
      if (f.dep === home) away -= gap
      else if (gap >= 8 * HOUR) slept = true
    })
    const abroad = flights.map(f => f.arr).filter(a => a !== home && !isGermany(a)).at(-1) ?? ''
    const first = dateAt(start(flights[0]), home)
    const end = dateAt(endOf(last), last.arr)
    if (!slept) {
      // Ohne Übernachtung zählt ein einziger Tag, über Nacht der mit dem größeren Teil der Abwesenheit.
      if (away <= 8 * HOUR) continue
      const midnight = Date.parse(new Date(time(endOf(last))).toISOString().slice(0, 10))
      add(first !== end && time(endOf(last)) - midnight > midnight - time(start(flights[0])) ? end : first, abroad, 'part', false)
      continue
    }
    for (let date = first; date <= end; date = nextDay(date)) {
      const reached = flights.filter(f => dateAt(endOf(f), f.arr) <= date).at(-1)?.arr ?? ''
      add(date, date === end ? abroad : isGermany(reached) ? '' : reached, date === first || date === end ? 'part' : 'full', date !== first)
    }
  }
  const counted = [...best].filter(([, amount]) => amount > 0)
  return { due: counted.reduce((sum, [, amount]) => sum + amount, 0), days: counted.length, missing: missing.size }
}
