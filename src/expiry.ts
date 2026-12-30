import type { Expiry } from './model'

export const expiryKinds = [
  ['medical', 'Medical'], ['rating', 'Rating'], ['language', 'Language proficiency'], ['other', 'Other'],
] as const

/** Vorlauf der Erinnerung, je Nachweis änderbar. */
export const defaultRemind = 90

const DAY = 86_400_000

/** Tage bis zum Ablauf. Am Ablauftag selbst ist der Nachweis noch gültig (0). */
export const daysLeft = (expires: string, today: string) =>
  Math.round((Date.parse(expires) - Date.parse(today)) / DAY)

export function expiryStatus(e: Pick<Expiry, 'expires' | 'remind'>, today: string): 'expired' | 'due' | 'valid' {
  if (!e.expires) return 'valid'
  const days = daysLeft(e.expires, today)
  return days < 0 ? 'expired' : days <= e.remind ? 'due' : 'valid'
}

/** Früheste zuerst, ohne Ablaufdatum am Ende. */
export const byExpiry = (a: Expiry, b: Expiry) =>
  (a.expires || '9').localeCompare(b.expires || '9') || a.name.localeCompare(b.name)

export function remaining(expires: string, today: string) {
  const days = daysLeft(expires, today)
  if (days === 0) return 'Expires today'
  const text = Math.abs(days) === 1 ? '1 day' : `${Math.abs(days)} days`
  return days < 0 ? `Expired ${text} ago` : `${text} left`
}

/** Heutiges Datum am Ort des Geräts. */
export function localToday(now = new Date()) {
  const two = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
}
