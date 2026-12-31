import { daysLeft } from './expiry'
import type { Expiry } from './model'

/*
 * Neue Ablaufdaten nach bestandenem Check.
 * LPC: Musterberechtigung und IR gelten 1 Jahr (FCL.740 (a), FCL.625 (a)). In den letzten 3 Monaten vor Ablauf zählt das
 * neue Jahr ab dem alten Ablauf (FCL.740.A (a)(1), FCL.625 (b)), sonst ab dem Check. Jeweils bis zum Monatsende (ARA.FCL).
 * OPC: 6 Kalendermonate (ORO.FC.230 (b)). Zählung ab Monatsende und die 3-Monats-Regel stehen in der Fassung von 2013
 * unter ORO.FC.230 (g) und (h); in der aktuellen Fassung dort nicht mehr gefunden. Maßgeblich ist das Betriebshandbuch.
 */
export const checkKinds = [['lpc', 'LPC'], ['opc', 'OPC']] as const
export type Check = (typeof checkKinds)[number][0]
const months: Record<Check, number> = { lpc: 12, opc: 6 }

/** Letzter Tag des Monats, der `add` Monate nach dem Monat von `date` liegt. */
function endOfMonth(date: string, add: number) {
  const [year, month] = date.split('-').map(Number)
  return new Date(Date.UTC(year, month + add, 0)).toISOString().slice(0, 10)
}

/** Gleicher Tag `count` Monate früher, höchstens der letzte Tag des Zielmonats. */
function monthsBefore(date: string, count: number) {
  const last = endOfMonth(date, -count)
  const day = date.slice(8)
  return day < last.slice(8) ? last.slice(0, 8) + day : last
}

export type Basis = 'expiry' | 'check' | 'renewal'

export function nextExpiry(check: Check, date: string, old = ''): { expires: string; basis: Basis } {
  const inWindow = old && date <= old && date >= monthsBefore(old, 3)
  return {
    expires: endOfMonth(inWindow ? old : date, months[check]),
    basis: inWindow ? 'expiry' : old && date > old ? 'renewal' : 'check',
  }
}

export interface Update {
  check: Check
  expiry: Expiry // bisheriger Stand; bei neuen Nachweisen ohne Ablaufdatum
  isNew: boolean
  expires: string
  basis: Basis
  apply: boolean
}

const isOpc = (name: string) => /\bOPC\b|operator proficiency/i.test(name)
const isIr = (name: string) => /\bIR\b|instrument/i.test(name)

/** Vorschläge zu einem Check. Verkürzen würde keiner davon ein Datum: solche Zeilen sind nicht angekreuzt. */
export function proposeUpdates(check: Check, date: string, type: string, expiries: Expiry[]): Update[] {
  const add = (name: string): Update => ({
    check, isNew: true, apply: true, ...nextExpiry(check, date),
    expiry: { id: `new-${check}-${name}`, updatedAt: '', kind: 'rating', name, expires: '', remind: 90 },
  })
  const family = type.trim().toUpperCase().slice(0, 3)
  const matches = (e: Expiry) => check === 'opc' || isIr(e.name) || (family.length === 3 && e.name.toUpperCase().includes(family))
  const found = expiries.filter(e => e.expires && (check === 'opc' ? isOpc(e.name) : e.kind === 'rating' && !isOpc(e.name)))
  const updates = found.map((expiry): Update => {
    const next = nextExpiry(check, date, expiry.expires)
    return { check, expiry, isNew: false, ...next, apply: matches(expiry) && daysLeft(next.expires, expiry.expires) > 0 }
  })
  if (check === 'opc') return updates.length ? updates : [add('OPC')]
  const typed = found.some(e => family.length === 3 && e.name.toUpperCase().includes(family))
  if (!typed) updates.push(add(`${type.trim().toUpperCase()} type rating`.trim()))
  if (!found.some(e => isIr(e.name))) updates.push({ ...add('IR'), apply: !typed }) // steht es nicht einzeln da, gehört es oft zum Rating
  return updates
}
