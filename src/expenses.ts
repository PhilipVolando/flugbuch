import type { Rate } from './mealRates'
import type { Synced } from './model'

/** Alle Beträge in Cent, alle Entfernungen in vollen Kilometern für die einfache Strecke. */
export const travelModes = [['flight', 'Flight'], ['public', 'Train or public transport'], ['car', 'Own car'], ['shared', 'Taxi or car sharing'], ['none', 'No travel']] as const
export type TravelMode = (typeof travelModes)[number][0]
/** Weg vor oder nach dem Flug: Wohnung bis Abflughafen oder Zielflughafen bis Arbeitsort. */
export const wayModes = [['public', 'Public transport'], ['car', 'Own car'], ['shared', 'Taxi or car sharing']] as const
export type WayMode = (typeof wayModes)[number][0]
export interface Way { mode: WayMode; cost: number; km?: number }
/** `access` und `onward` gibt es nur bei Flügen. Ohne `access` gilt der Weg zum Flughafen aus den Einstellungen, ohne `onward` sind es 0 km. */
export interface Leg { mode: TravelMode; cost: number; known?: boolean; access?: Way; onward?: Way } // known: auch 0 € ist ein eingetragener Preis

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
  meals?: number // Verpflegungspauschale, soweit nicht steuerfrei erstattet
  mealsAt?: string // Ort für den Satz, ohne Angabe Deutschland
  note: string
  // Nur bei Einträgen aus Logbuch und Kalender, siehe autoExpenses.ts
  state?: 'skip' | 'auto' // nicht zählen, oder die Änderungen verwerfen
  ownDates?: boolean // Tage von Hand geändert
  stayed?: boolean // danach nicht nach Hause gefahren
  askHotel?: boolean
}

export const categories = [
  ['uniform', 'Uniform and cleaning'], ['equipment', 'Work equipment'], ['training', 'Training and courses'], ['medical', 'Medical and licence'],
  ['phone', 'Phone and internet (work share)'], ['account', 'Bank account fee'], ['insurance', 'Work insurance'], ['meals', 'Meal allowance difference'],
  ['furniture', 'Second home: furniture and household'], ['application', 'Job applications'], ['union', 'Trade union'], ['other', 'Other'],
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
  airportMode?: WayMode // ohne Angabe Bahn und ÖPNV
  onward?: Way // Zielflughafen bis Arbeitsort
  from?: string // gültig ab, ohne Angabe schon immer
  commute?: boolean // erst mit dieser Angabe entstehen Einträge automatisch
  home?: string
  airport?: string
  simElsewhere?: boolean
  simKm?: number // Wohnung bis Simulator
  simAt?: string // Flughafen in der Nähe, wenn er im Ausland steht
}

/** Zeitkarte wie das Deutschlandticket, Beträge je Monat. */
export interface Pass extends Synced {
  kind: 'pass'
  title: string
  from: string // YYYY-MM
  to?: string // ohne Angabe läuft sie weiter
  price: number
  refund: number // steuerfreier Zuschuss des Arbeitgebers
}

/** Zweitwohnung oder festes Zimmer in der Nähe der Home Base (doppelte Haushaltsführung), Beträge je Monat. */
export interface Room extends Synced {
  kind: 'room'
  from: string // YYYY-MM
  to?: string // ohne Angabe läuft sie weiter
  rent: number // mit Nebenkosten
  parking: number
  household?: boolean // eigener Haushalt am Wohnort mit finanzieller Beteiligung, sonst zählt nichts
}
/** Was der Arbeitgeber in einem Jahr an Verpflegungspauschalen steuerfrei gezahlt hat. Was zusteht, rechnet allowances.ts aus den Flügen. */
export interface PaidMeals extends Synced {
  kind: 'meals'
  year: number
  paid: number
  breakfast: boolean // Frühstück im Hotel vom Arbeitgeber
}
/** Lücke zwischen zwei Flügen, die keine Positionierung war. Die id nennt den Flug danach. */
export interface NoPositioning extends Synced { kind: 'gap' }
export type Expense = Trip | Cost | Pass | Room | PaidMeals | NoPositioning | TravelSettings

export const noSettings: TravelSettings = { id: 'settings', updatedAt: '', kind: 'settings', mode: 'car' }
export const emptyTrip = (s: TravelSettings, date: string): Trip => ({
  id: crypto.randomUUID(), updatedAt: '', kind: 'trip', from: date, to: date, title: '', purpose: 'base',
  there: { mode: s.mode, cost: 0 }, back: { mode: s.mode, cost: 0 }, hotel: 0, other: 0, note: '',
})
export const emptyCost = (date: string): Cost =>
  ({ id: crypto.randomUUID(), updatedAt: '', kind: 'cost', date, category: 'uniform', amount: 0, note: '' })

export const emptyPass = (year: number): Pass =>
  ({ id: crypto.randomUUID(), updatedAt: '', kind: 'pass', title: 'Deutschlandticket', from: `${year}-01`, to: `${year}-12`, price: 0, refund: 0 })

export const emptyRoom = (month: string): Room =>
  ({ id: crypto.randomUUID(), updatedAt: '', kind: 'room', from: month, rent: 0, parking: 0 })

export const isTicket = (e: Expense): e is Pass => e.kind === 'pass' && e.title === 'Deutschlandticket'
export const covers = (p: Pass | Room, month: string) => p.from <= month && (!p.to || month <= p.to)
/** Monatspreis des Deutschlandtickets in Cent. */
export const ticketPrice = (year: number) => year >= 2027 ? 6680 : year === 2026 ? 6300 : year === 2025 ? 5800 : 4900
/** Wer den üblichen Preis zahlt, zahlt auch den des nächsten Jahres. Ein eigener Preis bleibt stehen. */
export const priceIn = (p: Pass, year: number) => isTicket(p) && p.price === ticketPrice(Number(p.from.slice(0, 4))) ? ticketPrice(year) : p.price

/** Einstellungen, die an einem Tag gelten. */
export function settingsAt(list: TravelSettings | TravelSettings[], date: string): TravelSettings {
  const all = [list].flat().sort((a, b) => (a.from ?? '').localeCompare(b.from ?? ''))
  return all.filter(s => (s.from ?? '') <= date).at(-1) ?? all[0] ?? noSettings
}

export const accessOf = (leg: Leg, s: TravelSettings): Way => ({ mode: s.airportMode ?? 'public', cost: 0, ...leg.access, km: s.airportKm })

/** Was für den Weg bezahlt wurde und zählen kann. Zur Home Base zählen Taxi und Carsharing nicht, eigenes Auto nie nach Belegen. */
export function legCost(leg: Leg, purpose: Purpose): number {
  const counts = (mode: TravelMode) => mode === 'flight' || mode === 'public' || (mode === 'shared' && purpose !== 'base')
  const ways = leg.mode === 'flight' ? [leg.access, leg.onward] : []
  return ways.reduce((sum, w) => sum + (w && counts(w.mode) ? w.cost : 0), counts(leg.mode) ? leg.cost : 0)
}

export const hasRoom = (rooms: Room[], month: string) => rooms.some(r => r.household && covers(r, month))
const mondayOf = (date: string) => {
  const day = new Date(`${date}T00:00Z`)
  return new Date(day.getTime() - (day.getUTCDay() + 6) % 7 * 86_400_000).toISOString().slice(0, 10)
}
export const wayKey = (t: Trip, way: 'there' | 'back') => `${t.id}:${way}`
/**
 * Wege zwischen Wohnung und Home Base, die mit einer Zweitwohnung nicht zählen: je Kalenderwoche gilt nur eine Heimfahrt,
 * also ein Hinweg und ein Rückweg (§ 9 Abs. 1 Satz 3 Nr. 5 EStG). Es bleibt der mit dem teuersten Ticket.
 */
export function extraWays(trips: Trip[], rooms: Room[]): Set<string> {
  const best = new Map<string, { key: string; cost: number }>()
  const extra = new Set<string>()
  const ways = trips.filter(t => t.purpose === 'base' && !t.state && !t.deleted)
    .flatMap(t => [{ t, way: 'there' as const, date: t.from }, { t, way: 'back' as const, date: t.to }])
    .filter(w => w.t[w.way].mode !== 'none' && hasRoom(rooms, w.date.slice(0, 7))).sort((a, b) => a.date.localeCompare(b.date))
  for (const { t, way, date } of ways) {
    const week = way + mondayOf(date)
    const now = { key: wayKey(t, way), cost: legCost(t[way], 'base') }
    const old = best.get(week)
    if (old) extra.add(old.cost >= now.cost ? now.key : old.key)
    if (!old || now.cost > old.cost) best.set(week, now)
  }
  return extra
}

/** Verpflegungspauschale, § 9 Abs. 4a EStG: kleiner Satz am An- und Abreisetag oder an einem Tag über 8 Stunden, sonst der volle. */
export const mealsFor = (t: Pick<Trip, 'from' | 'to'>, rate: Rate) => {
  const days = Math.round((Date.parse(t.to) - Date.parse(t.from)) / 86_400_000) + 1
  return days === 1 ? rate.part : 2 * rate.part + (days - 2) * rate.full
}

/** Beträge, die Finanzämter meist ohne Nachweis hinnehmen. Einen Anspruch darauf gibt es nicht. */
export const ACCOUNT_FLAT = 1600
export const EQUIPMENT_FLAT = 11_000
/** Telefon und Internet ohne Einzelnachweis: 20 % der Rechnung, höchstens 20 € im Monat (R 9.1 Abs. 5 LStR). */
export const phoneShare = (monthly: number, months: number) => Math.min(Math.round(monthly / 5), 2000) * months

/**
 * Waschen zu Hause in Cent je kg, für Haushalte mit 1, 2, 3 und ab 4 Personen. Erhebung der Verbraucherverbände von 2002, neuere gibt es nicht.
 * Der BFH lässt die Schätzung zu (VI R 53/92).
 */
export const washing = { hot: ['90 °C', [77, 50, 43, 37]], warm: ['60 °C', [76, 48, 41, 35]], easy: ['Easy care', [88, 60, 53, 47]] } as const
export const drying = { none: ['No dryer', [0, 0, 0, 0]], vented: ['Vented dryer', [41, 26, 23, 19]], condenser: ['Condenser dryer', [55, 34, 29, 24]] } as const
const IRONING = [7, 5, 5, 5]
export interface Laundry { kg: number; people: number; wash: keyof typeof washing; dry: keyof typeof drying; iron: boolean }
export function laundryCost({ kg, people, wash, dry, iron }: Laundry): number {
  const i = Math.min(Math.max(people, 1), 4) - 1
  return Math.round(kg * (washing[wash][1][i] + drying[dry][1][i] + (iron ? IRONING[i] : 0)))
}

/** Arbeitnehmer-Pauschbetrag, § 9a Satz 1 Nr. 1 EStG. */
export const ALLOWANCE = 123_000
/** Höchstbetrag ohne eigenes Auto, § 9 Abs. 1 Satz 3 Nr. 4 EStG. */
const PUBLIC_CAP = 450_000
/** Unterkunft am Arbeitsort je Monat, § 9 Abs. 1 Satz 3 Nr. 5 Satz 4 EStG. Stellplatz (BFH VI R 4/23) und Möbel (BFH VI R 18/17) zählen daneben. */
export const ROOM_CAP = 100_000

/** Entfernungspauschale für einen Arbeitstag. Bis 2025 galten für die ersten 20 km 0,30 €. */
export const distanceAllowance = (km: number, year: number) =>
  year >= 2026 ? km * 38 : Math.min(km, 20) * 30 + Math.max(km - 20, 0) * 38

export interface YearTotal { travel: number; hotel: number; room: number; meals: number; costs: number; applications: number; total: number; above: number; missingKm: number
  distance: number; tickets: number } // Entfernungspauschale aller Wege zur Home Base und die Tickets, nur der höhere Betrag zählt

/**
 * Werbungskosten eines Jahres. Hinweg und Übernachtung zählen im Jahr des ersten Tages, der Rückweg in dem des letzten.
 * Zur Home Base (BMF-Schreiben vom 18.11.2021): Entfernungspauschale, je Weg zur Hälfte (Rz. 15). Flug mit den tatsächlichen Kosten,
 * dazu die Pauschale für die Wege zu und von den Flughäfen (Rz. 4). Ohne eigenes Auto höchstens 4.500 € (Rz. 10, 11).
 * Tickets samt Zeitkarten zählen nur, wenn sie im Jahr über der gesamten Pauschale liegen, auch der für Auto und Carsharing
 * (Rz. 2, 22 mit Beispielen 6 bis 8). Zuschüsse des Arbeitgebers mindern beides (§ 3 Nr. 15 EStG). Zeitkarten zählen bis `lastMonth`.
 * Mit einer Zweitwohnung zählt eine Heimfahrt je Woche, für sie gilt der Höchstbetrag nicht (Nr. 5 Satz 7 verweist nur auf Nr. 4 Satz 3 bis 5).
 * Taxi zählt nur mit der Pauschale (BFH VI R 26/20), Carsharing wird hier ebenso behandelt.
 * `mealsDue`: Verpflegungspauschalen aus den Flügen, es zählt nur, was der Arbeitgeber nicht steuerfrei gezahlt hat.
 * An einen anderen Dienstort: tatsächliche Kosten, eigenes Auto 0,30 € je gefahrenem Kilometer.
 */
export function yearTotal(expenses: Expense[], all: TravelSettings | TravelSettings[], year: number, lastMonth = '9999-12', mealsDue = 0): YearTotal {
  const inYear = (date: string) => date.startsWith(`${year}-`)
  let direct = 0, carKm = 0, otherKm = 0, tickets = 0, usesPublic = false, hotel = 0, costs = 0, union = 0, applications = 0, missingKm = 0
  const rooms = expenses.filter(e => e.kind === 'room').filter(r => !r.deleted && r.household)
  const extra = extraWays(expenses.filter(e => e.kind === 'trip'), rooms)
  for (const e of expenses) {
    if (e.deleted) continue
    if (e.kind === 'cost' && inYear(e.date)) {
      if (e.category === 'union') union += e.amount
      else if (e.category === 'application') applications += e.amount
      else costs += e.amount
    }
    if (e.kind !== 'trip' || e.state) continue
    const settings = settingsAt(all, e.from)
    for (const [way, date] of [['there', e.from], ['back', e.to]] as const) {
      const leg = e[way]
      if (!inYear(date) || leg.mode === 'none' || extra.has(wayKey(e, way))) continue
      const flight = leg.mode === 'flight'
      const ways: Way[] = flight ? [accessOf(leg, settings), ...(leg.onward ? [leg.onward] : [])] : [{ mode: leg.mode as WayMode, cost: leg.cost, km: e.purpose === 'base' ? e.km ?? settings.km : e.km }]
      if (e.purpose === 'base') {
        if (flight) direct += leg.cost
        let before = 0
        for (const { mode, cost, km } of ways) {
          const half = (distanceAllowance(before + (km ?? 0), year) - distanceAllowance(before, year)) / 2
          before += km ?? 0
          if (mode === 'car' || hasRoom(rooms, date.slice(0, 7))) carKm += half
          else otherKm += half
          if (mode === 'public') { tickets += cost; usesPublic = true }
          if (km === undefined && !flight) missingKm++
        }
      } else {
        const value = legCost(leg, e.purpose) + ways.reduce((sum, w) => sum + (w.mode === 'car' ? (w.km ?? 0) * 30 : 0), 0)
        if (leg.mode === 'car' && !e.km) missingKm++
        if (e.purpose === 'application') applications += value
        else direct += value
      }
    }
    if (!inYear(e.from)) continue
    if (e.purpose === 'application') applications += e.hotel + e.other + (e.meals ?? 0)
    else { hotel += e.hotel; costs += e.other + (e.meals ?? 0) }
  }
  // Zeitkarten zählen nur, wenn damit in diesem Jahr auch zur Home Base gefahren wurde.
  const monthsOf = (e: Pass | Room) => Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`).filter(m => covers(e, m) && m <= lastMonth)
  let refund = 0
  for (const e of expenses) {
    if (e.deleted || e.kind !== 'pass' || !usesPublic) continue
    const months = monthsOf(e).length
    tickets += months * priceIn(e, year)
    refund += months * e.refund
  }
  const distance = Math.round(carKm + Math.min(otherKm, PUBLIC_CAP))
  const travel = Math.round(direct + Math.max(0, Math.max(distance, tickets) - refund))
  // Was in einem Monat unter dem Höchstbetrag bleibt, darf in anderen Monaten des Jahres genutzt werden.
  const sumOf = (key: 'rent' | 'parking') => rooms.reduce((sum, r) => sum + monthsOf(r).length * r[key], 0)
  const room = Math.min(sumOf('rent'), new Set(rooms.flatMap(monthsOf)).size * ROOM_CAP) + sumOf('parking')
  const paidMeals = expenses.filter(e => e.kind === 'meals').find(e => !e.deleted && e.year === year)
  const meals = paidMeals ? Math.max(0, mealsDue - paidMeals.paid) : 0
  const withoutUnion = travel + hotel + room + meals + costs + applications
  // Gewerkschaftsbeiträge zählen seit 2026 neben dem Pauschbetrag (§ 9a Satz 3 EStG).
  const above = year >= 2026 ? Math.max(0, withoutUnion - ALLOWANCE) + union : Math.max(0, withoutUnion + union - ALLOWANCE)
  return { travel, hotel, room, meals, costs: costs + union, applications, total: withoutUnion + union, above, missingKm, distance, tickets }
}

/** „59,93“, „59.93“ und „1.234,50“ werden zu Cent. Leer ist 0. Unlesbares und Mehrdeutiges wie „1.234“ ist null. */
export function toCents(text: string): number | null {
  const t = text.replace(/[\s€]/g, '')
  if (!t) return 0
  const match = /^(\d{1,3}(?:[.,]\d{3})+(?=[.,]\d{1,2}$)|\d+)(?:[.,](\d{1,2}))?$/.exec(t)
  return match ? Number(match[1].replace(/[.,]/g, '')) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : null
}
export const showMoney = (cents: number) => (cents / 100).toLocaleString('en-GB', { style: 'currency', currency: 'EUR' })
export const inputMoney = (cents: number) => (cents ? (cents / 100).toFixed(2) : '')
