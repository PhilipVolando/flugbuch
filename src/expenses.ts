import { endOf, type Flight, type Synced } from './model'

/** Alle Beträge in Cent, alle Entfernungen in vollen Kilometern für die einfache Strecke. */
export const travelModes = [['flight', 'Flight'], ['public', 'Train or public transport'], ['car', 'Own car'], ['none', 'No travel']] as const
export type TravelMode = (typeof travelModes)[number][0]
export interface Leg { mode: TravelMode; cost: number }

/** Dienst an der Home Base, Dienst an einem anderen Ort oder Bewerbung. Davon hängt ab, wie der Weg zählt. */
export const purposes = [
  ['base', 'Duty from home base'], ['away', 'Duty or training elsewhere'], ['application', 'Job application'],
] as const
export type Purpose = (typeof purposes)[number][0]

export interface Trip extends Synced {
  kind: 'trip'
  from: string // YYYY-MM-DD
  to: string
  title: string
  purpose: Purpose
  there: Leg
  back: Leg
  km?: number // nur wenn anders als in den Einstellungen, 0 rechnet mit dem Ticket; bei anderem Dienstort mit dem Auto nötig
  hotel: number
  other: number
  note: string
}

export const categories = [
  ['uniform', 'Uniform and cleaning'], ['equipment', 'Work equipment'], ['training', 'Training and courses'], ['medical', 'Medical and licence'],
  ['phone', 'Phone and internet (work share)'], ['account', 'Bank account fee'], ['insurance', 'Work insurance'], ['meals', 'Meal allowance difference'],
  ['application', 'Job applications'], ['union', 'Trade union'], ['other', 'Other'],
] as const
export type Category = (typeof categories)[number][0]

export interface Cost extends Synced {
  kind: 'cost'
  date: string
  category: Category
  amount: number
  note: string
}

export interface TravelSettings extends Synced {
  kind: 'settings'
  mode: TravelMode
  km?: number // Wohnung bis Home Base
  airportKm?: number // Wohnung bis Abflughafen
}
export type Expense = Trip | Cost | TravelSettings

export const noSettings: TravelSettings = { id: 'settings', updatedAt: '', kind: 'settings', mode: 'car' }
export const emptyTrip = (s: TravelSettings, date: string): Trip => ({
  id: crypto.randomUUID(), updatedAt: '', kind: 'trip', from: date, to: date, title: '', purpose: 'base',
  there: { mode: s.mode, cost: 0 }, back: { mode: s.mode, cost: 0 }, hotel: 0, other: 0, note: '',
})
export const emptyCost = (date: string): Cost =>
  ({ id: crypto.randomUUID(), updatedAt: '', kind: 'cost', date, category: 'uniform', amount: 0, note: '' })

/** Arbeitnehmer-Pauschbetrag, § 9a Satz 1 Nr. 1 EStG. */
export const ALLOWANCE = 123_000
/** Höchstbetrag ohne eigenes Auto, § 9 Abs. 1 Satz 3 Nr. 4 EStG. */
const PUBLIC_CAP = 450_000

/** Entfernungspauschale für einen Arbeitstag. Bis 2025 galten für die ersten 20 km 0,30 €. */
export const distanceAllowance = (km: number, year: number) =>
  year >= 2026 ? km * 38 : Math.min(km, 20) * 30 + Math.max(km - 20, 0) * 38

export interface YearTotal { travel: number; hotel: number; costs: number; applications: number; total: number; above: number; missingKm: number }

/**
 * Werbungskosten eines Jahres. Hinweg und Übernachtung zählen im Jahr des ersten Tages, der Rückweg in dem des letzten.
 * Zur Home Base (BMF-Schreiben vom 18.11.2021): Entfernungspauschale, je Weg zur Hälfte (Rz. 15). Flug mit den tatsächlichen Kosten,
 * dazu die Pauschale bis zum Abflughafen (Rz. 4). Bahn und ÖPNV höchstens 4.500 €, höhere Ticketkosten im Jahr gehen vor (Rz. 2, 10).
 * An einen anderen Dienstort: tatsächliche Kosten, eigenes Auto 0,30 € je gefahrenem Kilometer.
 */
export function yearTotal(expenses: Expense[], settings: TravelSettings, year: number): YearTotal {
  const inYear = (date: string) => date.startsWith(`${year}-`)
  let direct = 0, publicKm = 0, publicCost = 0, hotel = 0, costs = 0, union = 0, applications = 0, missingKm = 0
  for (const e of expenses) {
    if (e.deleted) continue
    if (e.kind === 'cost' && inYear(e.date)) {
      if (e.category === 'union') union += e.amount
      else if (e.category === 'application') applications += e.amount
      else costs += e.amount
    }
    if (e.kind !== 'trip') continue
    for (const [leg, date] of [[e.there, e.from], [e.back, e.to]] as const) {
      if (!inYear(date) || leg.mode === 'none') continue
      if (e.purpose === 'base') {
        const km = e.km ?? settings.km
        const half = distanceAllowance(km ?? 0, year) / 2
        if (leg.mode === 'flight') direct += leg.cost + distanceAllowance(settings.airportKm ?? 0, year) / 2
        else if (leg.mode === 'car') direct += half
        else if (km) { publicKm += half; publicCost += leg.cost }
        else direct += leg.cost
        if (km === undefined && leg.mode !== 'flight') missingKm++
      } else {
        const value = leg.mode === 'car' ? (e.km ?? 0) * 30 : leg.cost
        if (leg.mode === 'car' && !e.km) missingKm++
        if (e.purpose === 'application') applications += value
        else direct += value
      }
    }
    if (!inYear(e.from)) continue
    if (e.purpose === 'application') applications += e.hotel + e.other
    else { hotel += e.hotel; costs += e.other }
  }
  const travel = Math.round(direct + Math.max(Math.min(publicKm, PUBLIC_CAP), publicCost))
  const withoutUnion = travel + hotel + costs + applications
  // Gewerkschaftsbeiträge zählen seit 2026 neben dem Pauschbetrag (§ 9a Satz 3 EStG).
  const above = year >= 2026 ? Math.max(0, withoutUnion - ALLOWANCE) + union : Math.max(0, withoutUnion + union - ALLOWANCE)
  return { travel, hotel, costs: costs + union, applications, total: withoutUnion + union, above, missingKm }
}

export interface Tour { from: string; to: string; title: string; purpose: Purpose }

/** Touren und Simulatortage aus dem Logbuch. Rundflüge und Entwürfe zählen nicht. */
export function toursOf(flights: Flight[], homeBase: string, code: (icao: string) => string): Tour[] {
  const real = flights.filter(f => !f.draft && !f.deleted).sort((a, b) => (a.date + a.off).localeCompare(b.date + b.off))
  const tours: Tour[] = []
  let open: { from: string; to: string; stops: string[] } | undefined
  const close = () => {
    if (open) tours.push({ from: open.from, to: open.to, title: open.stops.map(code).join('-'), purpose: homeBase && open.stops[0] !== homeBase ? 'away' : 'base' })
    open = undefined
  }
  const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000
  for (const f of real) {
    if (f.kind !== 'flight' || !f.dep || !f.arr || f.dep === f.arr) continue
    if (open && (days(open.to, f.date) > 14 || f.dep === open.stops[0])) close()
    open ??= { from: f.date, to: f.date, stops: [f.dep] }
    open.to = endOf(f).slice(0, 10)
    open.stops.push(f.arr)
    if (f.arr === open.stops[0] || f.arr === homeBase) close()
  }
  close()
  let sim: Tour | undefined
  for (const f of real.filter(f => f.kind === 'fstd')) {
    if (sim && days(sim.to, f.date) <= 1) sim.to = f.date
    else tours.push(sim = { from: f.date, to: f.date, title: 'Simulator', purpose: 'away' })
  }
  return tours.sort((a, b) => b.from.localeCompare(a.from))
}

/** Touren, zu denen es noch keinen Eintrag gibt, der sich zeitlich überschneidet. */
export const openTours = (tours: Tour[], expenses: Expense[]) =>
  tours.filter(t => !expenses.some(e => e.kind === 'trip' && !e.deleted && e.from <= t.to && e.to >= t.from))

/** „59,93“, „59.93“ und „1.234,50“ werden zu Cent. Leer ist 0. Unlesbares und Mehrdeutiges wie „1.234“ ist null. */
export function toCents(text: string): number | null {
  const t = text.replace(/[\s€]/g, '')
  if (!t) return 0
  const match = /^(\d{1,3}(?:[.,]\d{3})+(?=[.,]\d{1,2}$)|\d+)(?:[.,](\d{1,2}))?$/.exec(t)
  return match ? Number(match[1].replace(/[.,]/g, '')) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : null
}
export const showMoney = (cents: number) => (cents / 100).toLocaleString('en-GB', { style: 'currency', currency: 'EUR' })
export const inputMoney = (cents: number) => (cents ? (cents / 100).toFixed(2) : '')
