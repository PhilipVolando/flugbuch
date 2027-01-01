import { covers, extraWays, priceIn, settingsAt, wayKey, type Expense, type Leg, type Pass, type Purpose, type TravelSettings, type Trip } from './expenses'
import { emptyFlight, endOf, isPositioning, type Flight } from './model'

/** Eine Tour, ein Training oder ein Standby aus Logbuch und Kalender. */
export interface Tour { id: string; from: string; to: string; title: string; purpose: Purpose; done: boolean; sim?: boolean; flights: Flight[] }

const DAY = 86_400_000
const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / DAY

/**
 * Touren und Simulatortage aus dem Logbuch. Rundflüge und Entwürfe zählen nicht. Weniger als 10 h Pause an der Home Base
 * ist keine Ruhezeit, mehrere Umläufe am Tag sind also ein Dienst mit einer Anreise. `joinSim`: aufeinanderfolgende
 * Simulatortage sind eine Reise. Touren von anderen Orten zählen nur mit zwei Piloten, sonst kämen private Flüge dazu.
 */
export function toursOf(flights: Flight[], homeBase: string, code: (icao: string) => string, today = '9999-12-31', joinSim = (_date: string) => true): Tour[] {
  const real = flights.filter(f => !f.draft && !f.deleted).sort((a, b) => (a.date + a.off).localeCompare(b.date + b.off))
  interface Open { id: string; from: string; end: string; stops: string[]; closed: boolean; crewed: boolean; flights: Flight[] }
  const found: Open[] = []
  let open: Open | undefined
  for (const f of real) {
    const passenger = isPositioning(f)
    if ((f.kind !== 'flight' && !passenger) || !f.dep || !f.arr || f.dep === f.arr) continue
    if (open && (days(open.end.slice(0, 10), f.date) > 14 || f.dep === open.stops[0])) open = undefined
    const last = found.at(-1)
    if (!open && last?.closed && last.stops.at(-1) === f.dep && last.stops[0] === f.dep && f.off &&
      Date.parse(`${f.date}T${f.off}Z`) - Date.parse(`${last.end}Z`) < 10 * 3_600_000) { open = last; open.closed = false }
    // Zurück zur Home Base positioniert: gehört noch zur Tour davor.
    if (!open && passenger && last?.closed && last.stops.at(-1) === f.dep && days(last.end.slice(0, 10), f.date) <= 2) { open = last; open.closed = false }
    if (!open) found.push(open = { id: '', from: f.date, end: '', stops: [f.dep], closed: false, crewed: false, flights: [] })
    // Die Nummer der Tour kommt vom ersten eigenen Flug, damit sie bleibt, wenn später eine Positionierung davor dazukommt.
    if (!open.flights.some(x => x.kind === 'flight')) open.id = `tour-${f.id}`
    open.crewed ||= passenger || f.operation === 'MP'
    open.end = endOf(f)
    open.stops.push(f.arr)
    open.flights.push(f)
    if (f.arr === open.stops[0] || f.arr === homeBase) { open.closed = true; open = undefined }
  }
  const tours: Tour[] = found.flatMap(t => {
    const away = homeBase !== '' && t.stops[0] !== homeBase
    const to = t.end.slice(0, 10)
    return away && !t.crewed ? [] : [{
      id: t.id, from: t.from, to, title: t.stops.map(code).join('-'), purpose: away ? 'away' as const : 'base' as const, done: t.closed || days(to, today) > 14, flights: t.flights,
    }]
  })
  let sim: Tour | undefined
  for (const f of real.filter(f => f.kind === 'fstd')) {
    if (sim && (sim.to === f.date || (days(sim.to, f.date) <= 1 && joinSim(f.date)))) sim.to = f.date
    else tours.push(sim = { id: `tour-${f.id}`, from: f.date, to: f.date, title: 'Simulator', purpose: 'away', done: true, sim: true, flights: [] })
  }
  return tours.sort((a, b) => b.from.localeCompare(a.from))
}

/** Lücke zwischen zwei Flügen als Crew: `leg` ist die Vorlage für die Positionierung dazwischen, ihr Tag steht noch nicht fest. */
export interface Gap { id: string; days: string[]; leg: Flight }
/** Wo jemand nicht dort weiterfliegt, wo er gelandet ist. Erst ab 2026, weil es für frühere Jahre keine Sätze in der App gibt. */
export function gapsOf(flights: Flight[], homeBase: string): Gap[] {
  const legs = flights.filter(f => !f.draft && !f.deleted && f.off && f.on && f.dep && f.arr && (isPositioning(f) || (f.kind === 'flight' && f.operation === 'MP')))
    .sort((a, b) => (a.date + a.off).localeCompare(b.date + b.off))
  return homeBase ? legs.slice(1).flatMap((next, i): Gap[] => {
    const last = legs[i]
    if (last.arr === next.dep || next.date < '2026') return []
    const from = endOf(last).slice(0, 10)
    const all = Array.from({ length: days(from, next.date) + 1 }, (_, n) => new Date(Date.parse(from) + n * DAY).toISOString().slice(0, 10))
    // Von der Home Base weg kommen nur die Tage kurz vor dem Flug in Frage, zurück nur die kurz danach.
    const choice = last.arr === homeBase ? all.slice(-3) : next.dep === homeBase ? all.slice(0, 3) : all.slice(0, 15)
    return [{ id: `gap-${next.id}`, days: choice, leg: { ...emptyFlight(), kind: 'duty', dutyType: 'positioning', date: '', dep: last.arr, arr: next.dep } }]
  }) : []
}

/** Was nur der Mensch weiß. */
export type Need = 'there' | 'back' | 'hotel' | 'km' | 'meals'
/** `trip` ist so, wie er zählt. `raw` ist das, was beim Ändern gespeichert wird. */
export interface Item { trip: Trip; raw: Trip; needs: Need[]; auto: boolean; changed: boolean; arrived: boolean; extra: number } // extra: Wege, die neben der Zweitwohnung nicht zählen
export interface Standby { id: string; from: string; to: string }

const isAuto = (t: Trip) => t.id.startsWith('tour-') || t.id.startsWith('standby-')
const overlaps = (a: { from: string; to: string }, b: { from: string; to: string }) => a.from <= b.to && a.to >= b.from

/** Vorlage nach den Einstellungen, die am ersten Tag gelten. */
export function usualTrip(t: Pick<Tour, 'id' | 'from' | 'to' | 'title' | 'purpose' | 'sim'>, s: TravelSettings): Trip {
  const leg = (): Leg => ({ mode: s.mode, cost: 0, ...(s.mode === 'flight' && s.onward && !t.sim && t.purpose === 'base' && { onward: s.onward }) })
  const purpose = t.sim && !s.simElsewhere ? 'base' : t.purpose
  return {
    id: t.id, updatedAt: '', kind: 'trip', from: t.from, to: t.to, title: t.title, purpose, there: leg(), back: leg(), hotel: 0, other: 0, note: '',
    ...(t.sim && purpose === 'away' && s.simKm !== undefined && { km: s.simKm }),
    ...(t.sim && purpose === 'away' && s.simAt && { mealsAt: s.simAt }),
  }
}

/**
 * Zur Home Base zählt beim Zug auch ohne Preis die Entfernung. Gefragt wird trotzdem, sonst fehlt das Ticket im Jahresvergleich.
 * Wer in der Nähe wohnt, wird nicht bei jedem Dienst nach dem Busticket gefragt.
 */
function needsOf(t: Trip, sim: boolean, passes: Pass[], commute: boolean, extra: Set<string>): Need[] {
  const price = (leg: Leg, date: string) => !leg.cost && !leg.known &&
    (leg.mode === 'flight' || (leg.mode === 'public' && (t.purpose !== 'base' || commute) && !passes.some(p => covers(p, date.slice(0, 7)))))
  return [
    ...(!extra.has(wayKey(t, 'there')) && price(t.there, t.from) ? ['there' as const] : []), ...(!extra.has(wayKey(t, 'back')) && price(t.back, t.to) ? ['back' as const] : []),
    ...(t.askHotel && !t.hotel ? ['hotel' as const] : []),
    ...(t.purpose !== 'base' && t.km === undefined && [t.there, t.back].some(l => l.mode === 'car') ? ['km' as const] : []),
    ...(sim && t.purpose === 'away' && t.meals === undefined ? ['meals' as const] : []),
  ]
}

/**
 * Alle Fahrten samt denen, die von selbst entstehen. Gespeichert wird eine Tour erst, wenn jemand etwas ergänzt oder ändert.
 * Von Hand angelegte Fahrten am selben Tag gehen vor. Automatisch wird nur ab dem Tag, ab dem eine Einrichtung gilt.
 */
export function buildTrips(expenses: Expense[], flights: Flight[], homeBase: string, code: (icao: string) => string, today: string): { items: Item[]; standby: Standby[] } {
  const live = expenses.filter(e => !e.deleted)
  const stored = live.filter(e => e.kind === 'trip')
  const settings = live.filter(e => e.kind === 'settings')
  // Mit einer Zeitkarte gibt es keine Einzeltickets, mit einer BahnCard 25 oder 50 schon.
  const passes = live.filter(e => e.kind === 'pass').filter(p => !/bahncard\s*(25|50)/i.test(p.title))
  const own = stored.filter(t => !t.id.startsWith('tour-'))
  const usual = (date: string) => settingsAt(settings, date)
  const active = (date: string) => usual(date).commute !== undefined && (usual(date).from ?? '') <= date
  const tours = toursOf(flights, homeBase, code, today, date => usual(date).commute !== false).filter(t => t.done && t.to <= today)

  const list: Omit<Item, 'needs' | 'trip' | 'arrived' | 'extra'>[] = own.map(raw => ({ raw, auto: isAuto(raw), changed: isAuto(raw) }))
  const sims = new Set(tours.filter(t => t.sim).map(t => t.id))
  for (const t of stored.filter(t => t.id.startsWith('tour-') && !tours.some(x => x.id === t.id) && t.state !== 'auto')) list.push({ raw: t, auto: true, changed: true })
  for (const t of tours) {
    const change = stored.find(e => e.id === t.id && e.state !== 'auto')
    if (change) list.push({ raw: { ...change, title: t.title, ...(!change.ownDates && { from: t.from, to: t.to }) }, auto: true, changed: true })
    else if (active(t.from) && !own.some(e => overlaps(e, t))) list.push({ raw: usualTrip(t, usual(t.from)), auto: true, changed: false })
  }

  list.sort((a, b) => (a.raw.from + a.raw.to).localeCompare(b.raw.from + b.raw.to))
  let stayed = false
  const counted = list.map(({ raw, auto, changed }) => {
    const none: Leg = { mode: 'none', cost: 0 }
    const arrived = stayed && !raw.state
    const trip: Trip = { ...raw, ...(arrived && { there: none }), ...(raw.stayed && { back: none }) }
    if (!raw.state) stayed = !!raw.stayed
    return { raw, trip, auto, changed, arrived }
  })
  const extra = extraWays(counted.map(i => i.trip), live.filter(e => e.kind === 'room'))
  const items = counted.map((i): Item => ({
    ...i, extra: (['there', 'back'] as const).filter(way => extra.has(wayKey(i.trip, way))).length,
    needs: i.auto && !i.raw.state ? needsOf(i.trip, sims.has(i.raw.id), passes, !!usual(i.raw.from).commute, extra) : [],
  }))

  // Standby nur an Tagen, an denen nichts anderes geplant oder geflogen ist.
  const busy = (date: string) => items.some(i => i.raw.from <= date && date <= i.raw.to) ||
    flights.some(f => !f.deleted && !f.draft?.gone && (f.kind === 'flight' || f.kind === 'fstd') && f.date <= date && date <= endOf(f).slice(0, 10)) ||
    tours.some(t => t.from <= date && date <= t.to)
  const dates = [...new Set(flights.filter(f => f.kind === 'duty' && !f.deleted && !f.draft?.gone && (f.dutyType === 'standby' || f.dutyType === 'airport')).map(f => f.date))]
    .filter(d => d < today && active(d) && !busy(d)).sort()
  const standby: Standby[] = []
  for (const date of dates) {
    const last = standby.at(-1)
    if (last && days(last.to, date) === 1 && usual(date).commute) last.to = date
    else standby.push({ id: `standby-${date}`, from: date, to: date })
  }
  return { items: items.reverse(), standby: standby.reverse() }
}

const monthBefore = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 2, 1)).toISOString().slice(0, 7)

/** Was sich an den Deutschlandtickets ändert, wenn ab einem Monat eines gilt oder keines mehr. */
export function changeTicket(tickets: Pass[], month: string, ticket: { price: number; refund: number } | null, create: () => Pass): Pass[] {
  const now = tickets.find(p => covers(p, month))
  if (now && ticket && priceIn(now, Number(month.slice(0, 4))) === ticket.price && now.refund === ticket.refund) return []
  const ended = now && (now.from < month ? { ...now, to: monthBefore(month) } : { ...now, deleted: true })
  if (!ticket) return ended ? [ended] : []
  if (now && now.from === month) return [{ ...now, ...ticket }]
  const next = tickets.map(p => p.from).filter(m => m > month).sort()[0]
  const { to: _, ...fresh } = create()
  const to = now ? now.to : next && monthBefore(next)
  return [...(ended ? [ended] : []), { ...fresh, title: 'Deutschlandticket', from: month, ...ticket, ...(to && { to }) }]
}
