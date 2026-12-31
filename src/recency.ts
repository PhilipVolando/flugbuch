import { endOf, type Aircraft, type Flight } from './model'

/** FCL.060 (b)(1): in den letzten 90 Tagen je 3 Starts und Landungen als PF auf demselben Muster. */
const WINDOW = 90
const REQUIRED = 3
/** Ab so vielen Tagen vor Ablauf gilt es als dringend, auch wenn der Dienstplan nicht so weit reicht. */
const SOON = 30
const DAY = 86_400_000

const addDays = (date: string, days: number) => new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10)

/** Varianten mit gemeinsamer Musterberechtigung. Alle anderen Typen gelten einzeln. */
const families = [
  /^A3(18|19|20|21)$|^A(19|20|21)N$/,
  /^A33[02389]$/,
]
export function sameRating(a: string, b: string) {
  return a === b || families.some(f => f.test(a) && f.test(b))
}

export interface Recency {
  type: string
  validUntil?: string // letzter gültiger Tag; fehlt, wenn noch nie 3 zusammenkamen
  current: boolean
  needed: number // so viele Starts und Landungen fehlen, um über validUntil hinaus oder wieder aktuell zu sein
  attention: boolean // Vorausschau zeigen
  chances: Flight[] // geplante Flüge dieses Musters bis zum Ablauf, früheste zuerst
  next?: Flight // erster geplanter Flug danach
}

/** Stand je Muster, das im Dienstplan steht, sonst für das zuletzt geflogene. `now` ist „YYYY-MM-DDTHH:MM“ in UTC. */
export function recency(flights: Flight[], aircraft: Aircraft[], now: string): Recency[] {
  const today = now.slice(0, 10)
  const planes = new Map(aircraft.map(a => [a.id, a.icaoType]))
  const typeOf = (f: Flight) => (f.draft ? f.draft.type : planes.get(f.aircraftId)) ?? ''
  const sorted = [...flights].sort((a, b) => (a.date + a.off).localeCompare(b.date + b.off))
  const planned = sorted.filter(f => f.kind === 'flight' && f.draft && endOf(f) > now && typeOf(f))
  const flown = sorted.filter(f => f.kind !== 'duty' && !f.draft && typeOf(f))

  const types: string[] = []
  for (const type of planned.map(typeOf)) if (!types.some(t => sameRating(t, type))) types.push(type)
  const last = flown.filter(f => f.kind === 'flight').at(-1)
  if (!types.length && last) types.push(typeOf(last))

  return types.map(type => {
    const takeoffs: string[] = []
    const landings: string[] = []
    for (const f of flown) {
      if (f.pf === false || !sameRating(type, typeOf(f))) continue // PM zählt nicht
      const landed = f.landingsDay + f.landingsNight
      // Ältere Einträge kennen keine Starts, dort zählt jede Landung als Start mit.
      const started = f.takeoffsDay === undefined && f.takeoffsNight === undefined
        ? landed : (f.takeoffsDay ?? 0) + (f.takeoffsNight ?? 0)
      for (let i = 0; i < started; i++) takeoffs.push(f.date)
      for (let i = 0; i < landed; i++) landings.push(endOf(f).slice(0, 10))
    }
    const thirdLast = [takeoffs, landings].map(list => list.sort().at(-REQUIRED))
    const oldest = thirdLast.every(Boolean) ? (thirdLast as string[]).sort()[0] : undefined
    const validUntil = oldest && addDays(oldest, WINDOW)
    const current = validUntil !== undefined && validUntil >= today
    // Gezählt wird am Tag, an dem es nicht mehr reicht: nach dem Ablauf oder heute.
    const from = addDays(current ? addDays(validUntil, 1) : today, -WINDOW)
    const needed = Math.max(...[takeoffs, landings].map(list => REQUIRED - list.filter(d => d >= from).length))
    const own = planned.filter(f => sameRating(type, typeOf(f)))
    const chances = current ? own.filter(f => endOf(f).slice(0, 10) <= validUntil) : []
    const horizon = planned.at(-1)?.date ?? today
    return {
      type, validUntil, current, needed, chances, next: own.find(f => !chances.includes(f)),
      attention: !current || validUntil <= horizon || validUntil <= addDays(today, SOON),
    }
  })
}
