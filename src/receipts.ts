import type { Item } from './autoExpenses'
import { toCents, type Category, type Cost, type Trip } from './expenses'

/** Wofür eine Rechnung ist: ein Teil einer Fahrt oder eine eigene Ausgabe. */
export const tripUses = [
  ['there', 'Ticket, way there'], ['back', 'Ticket, way back'], ['both', 'Return ticket, half each way'], ['hotel', 'Hotel'],
  ['taxiThere', 'Taxi or sharing, way there'], ['taxiBack', 'Taxi or sharing, way back'], ['extra', 'Other trip cost'],
] as const
export type TripUse = (typeof tripUses)[number][0]
export const isTripUse = (use: TripUse | Category): use is TripUse => tripUses.some(([key]) => key === use)

type Kind = 'ticket' | 'hotel' | 'taxi' | Category
/** Was aus dem Text hervorgeht. `amount` in Cent, fehlt bei fremder Währung oder wenn kein Betrag erkannt wurde. */
export interface Receipt { kind?: Kind; amount?: number; foreign: boolean; dates: string[]; text: string }

const kinds: [Kind, RegExp][] = [
  ['hotel', /\b(hotel|übernachtung\w*|check-?in date|abreise|anreise|nights?|nächte|zimmer\w*|room|logis|motel|hostel|beherbergung\w*)\b/gi],
  ['taxi', /\b(taxi\w*|miles mobility|miles|car ?sharing|share now|free ?now|uber|bolt|sixt share|mietwagenfahrt|personenbeförderung|minutenpreis|ride|fahrpreis)\b/gi],
  ['ticket', /\b(flug\w*|flight|boarding|e-?ticket|passagier\w*|passenger|lufthansa|eurowings|airlines?|deutsche bahn|db fernverkehr|bahncard|fahrkarte\w*|sparpreis|flexpreis|ice \d+|ic \d+|hinfahrt|rückfahrt|hinflug|rückflug|zugticket)\b/gi],
  ['uniform', /\b(textilreinigung|reinigung|uniform\w*|dry cleaning|hemden?|wäscherei)\b/gi],
  ['medical', /\b(flugmedizin\w*|aeromedical|tauglichkeit\w*|medical|fliegerarzt|luftfahrt-bundesamt|austro control)\b/gi],
  ['union', /\b(gewerkschaft\w*|mitgliedsbeitrag|vereinigung cockpit)\b/gi],
  ['phone', /\b(mobilfunk\w*|telekom|vodafone|telefonica|internetanschluss|rufnummer)\b/gi],
  ['training', /\b(seminar\w*|lehrgang\w*|schulung\w*|kursgebühr\w*|training|sprachprüfung)\b/gi],
  ['equipment', /\b(headset|kopfhörer|koffer|trolley|tablet|ipad|fachliteratur)\b/gi],
]

const months = ['jan', 'feb', 'm[äa]r', 'apr', 'ma[iy]', 'jun', 'jul', 'aug', 'sep', 'o[kc]t', 'nov', 'de[zc]']
function datesIn(text: string): string[] {
  const found: string[] = []
  const add = (y: string, m: number, d: string) => {
    const iso = `${y.length === 2 ? `20${y}` : y}-${String(m).padStart(2, '0')}-${d.padStart(2, '0')}`
    const date = new Date(`${iso}T00:00Z`)
    if (!Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) && iso >= '2020') found.push(iso)
  }
  for (const m of text.matchAll(/(?<![\d.])(\d{1,2})[./]\s?(\d{1,2})[./]\s?(20\d\d|\d\d)(?![\d.]*\d)/g)) add(m[3], Number(m[2]), m[1])
  for (const m of text.matchAll(/\b(20\d\d)-(\d\d)-(\d\d)\b/g)) add(m[1], Number(m[2]), m[3])
  months.forEach((name, i) => {
    for (const m of text.matchAll(new RegExp(`\\b(\\d{1,2})\\.?\\s?${name}[a-zä]*\\.?,?\\s?(20\\d\\d|\\d\\d\\b)`, 'gi'))) add(m[2], i + 1, m[1])
    for (const m of text.matchAll(new RegExp(`\\b${name}[a-z]*\\.?\\s(\\d{1,2}),?\\s(20\\d\\d)`, 'gi'))) add(m[2], i + 1, m[1])
  })
  return [...new Set(found)].sort()
}

const MONEY = /(?<![\d.,:])(\d{1,3}(?:[.,]\d{3})+[.,]\d{2}|\d+[.,]\d{2})(?![\d:]|[.,]\d)/g
const amountsIn = (line: string) => [...line.matchAll(MONEY)].map(m => toCents(m[1])).filter(c => c !== null && c > 0) as number[]
const grand = /rechnungsbetrag|gesamtbetrag|gesamtpreis|gesamtsumme|endbetrag|zahlbetrag|zu zahlen|total amount|amount (due|paid)|grand total|brutto\s?betrag/i
const plain = /\b(summe|gesamt|total|betrag|brutto)\b/i
const net = /netto|mwst|ust\b|umsatzsteuer|\bvat\b|steuer|zwischensumme|subtotal|\btax\b|rückgeld|gegeben/i

/** Der Gesamtbetrag steht in der Zeile seiner Bezeichnung oder direkt darunter. Sonst gilt der höchste Betrag mit Euro. */
function totalIn(lines: string[]): number | undefined {
  for (const label of [grand, plain]) {
    const found = lines.flatMap((line, i) => !label.test(line) || (label === plain && net.test(line)) ? []
      : amountsIn(line).length ? amountsIn(line) : amountsIn(lines[i + 1] ?? ''))
    if (found.length) return Math.max(...found)
  }
  const euros = lines.filter(l => /€|\beur\b/i.test(l) && !net.test(l)).flatMap(amountsIn)
  return euros.length ? Math.max(...euros) : undefined
}

export function readReceiptText(text: string): Receipt {
  const lines = text.split('\n')
  const scores = kinds.map(([kind, words]) => ({ kind, n: new Set([...text.matchAll(words)].map(m => m[0].toLowerCase())).size })).sort((a, b) => b.n - a.n)
  const foreign = !/€|\beur(o|os)?\b/i.test(text) && /[$£¥]|\b(usd|gbp|chf|cad|aed|thb|dkk|sek|nok|pln|try|jpy)\b/i.test(text)
  return { kind: scores[0].n ? scores[0].kind : undefined, amount: foreign ? undefined : totalIn(lines), foreign, dates: datesIn(text), text }
}

const shift = (date: string, days: number) => new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10)
const within = (dates: string[], from: string, to: string) => dates.filter(d => from <= d && d <= to)

export interface Places { home: string[]; base: string[] } // Kürzel und Namen von Wohnort samt Abflughafen und von der Home Base
export interface Suggestion { item: Item; use: TripUse; score: number }

/** Steht der Wohnort zuerst, geht es zur Arbeit. Ist beides unklar, entscheidet das Datum. */
function direction(text: string, { home, base }: Places): 'there' | 'back' | 'both' | undefined {
  const at = (names: string[]) => names.flatMap(n => n ? [...text.matchAll(new RegExp(`(?<![A-Za-zÄÖÜäöü])${n.replace(/[^\wÄÖÜäöüß ]/g, '.')}(?![a-zäöü])`, n.length === 3 ? 'g' : 'gi'))].map(m => m.index) : [])
  if (/hin-? ?und ?(rückfahrt|rückflug|rückreise)|return ticket|round ?trip|(hinfahrt|hinflug)[\s\S]*(rückfahrt|rückflug)/i.test(text)) return 'both'
  const a = Math.min(...at(home)), b = Math.min(...at(base))
  return a === b ? undefined : a < b && b < Infinity ? 'there' : b < a && a < Infinity ? 'back' : undefined
}

/** Passende Fahrten, die beste zuerst. Ohne ein Datum in ihrer Nähe wird keine vorgeschlagen. */
export function suggest(r: Receipt, items: Item[], places: Places): Suggestion[] {
  if (r.kind && !['ticket', 'hotel', 'taxi'].includes(r.kind)) return []
  const way = direction(r.text, places)
  return items.filter(i => i.raw.state !== 'skip').flatMap((item): Suggestion[] => {
    const { from, to } = item.raw
    const open = (need: 'there' | 'back' | 'hotel') => item.needs.includes(need) ? 2 : 0
    if (r.kind === 'hotel') {
      const hits = within(r.dates, shift(from, -1), shift(to, 1)).length
      return hits ? [{ item, use: 'hotel', score: hits * 3 + open('hotel') }] : []
    }
    // Anreise am Vortag und Heimreise am Folgetag sind üblich, der Tag selbst passt besser.
    const near = (date: string, other: string) => r.dates.includes(date) ? 5 : r.dates.includes(other) ? 3 : 0
    const go = near(from, shift(from, -1)), home = near(to, shift(to, 1))
    if (!go && !home) return []
    const taxi = r.kind === 'taxi'
    if (way === 'both' && go && home && !taxi) return [{ item, use: 'both', score: go + home }]
    const found: Suggestion[] = []
    if (go) found.push({ item, use: taxi ? 'taxiThere' : 'there', score: go + (way === 'there' ? 4 : way === 'back' ? -4 : 0) + (taxi ? 0 : open('there')) })
    if (home) found.push({ item, use: taxi ? 'taxiBack' : 'back', score: home + (way === 'back' ? 4 : way === 'there' ? -4 : 0) + (taxi ? 0 : open('back')) })
    return found.sort((a, b) => b.score - a.score).slice(0, 1)
  }).sort((a, b) => b.score - a.score)
}

/** Was an dieser Stelle schon eingetragen ist. */
export function entered(t: Trip, use: TripUse): number {
  const taxi = (leg: Trip['there']) => leg.mode === 'flight' ? leg.access?.mode === 'shared' ? leg.access.cost : 0 : leg.mode === 'shared' ? leg.cost : 0
  switch (use) {
    case 'there': return t.there.cost
    case 'back': return t.back.cost
    case 'both': return t.there.cost + t.back.cost
    case 'hotel': return t.hotel
    case 'extra': return t.other
    case 'taxiThere': return taxi(t.there)
    case 'taxiBack': return taxi(t.back)
  }
}

/** Ein Taxi zum Bahnhof passt nicht neben ein Zugticket: Zur Home Base zählt es nicht, sonst gehört es zu den übrigen Kosten der Fahrt. */
export function taxiFits(t: Trip, use: TripUse): boolean {
  const leg = use === 'taxiThere' ? t.there : use === 'taxiBack' ? t.back : undefined
  return leg?.mode !== 'public' || (!leg.cost && !leg.known)
}

/** Trägt den Betrag in die Fahrt ein. Ein Ticket macht aus einer Fahrt mit dem Auto eine mit der Bahn. */
export function enter(t: Trip, use: TripUse, amount: number): Trip {
  const ticket = (leg: Trip['there'], cost: number): Trip['there'] => ({ ...leg, mode: leg.mode === 'flight' ? 'flight' : 'public', cost, known: true })
  const taxi = (leg: Trip['there']): Trip['there'] => leg.mode === 'flight' ? { ...leg, access: { mode: 'shared', cost: amount } } : { ...leg, mode: 'shared', cost: amount }
  switch (use) {
    case 'there': return { ...t, there: ticket(t.there, amount) }
    case 'back': return { ...t, back: ticket(t.back, amount) }
    case 'both': return { ...t, there: ticket(t.there, Math.floor(amount / 2)), back: ticket(t.back, Math.ceil(amount / 2)) }
    case 'hotel': return { ...t, hotel: amount, askHotel: false }
    case 'extra': return { ...t, other: amount }
    case 'taxiThere': return { ...t, there: taxi(t.there) }
    case 'taxiBack': return { ...t, back: taxi(t.back) }
  }
}
export const costOf = (category: Category, date: string, amount: number, note: string): Cost =>
  ({ id: crypto.randomUUID(), updatedAt: '', kind: 'cost', date, category, amount, note })
