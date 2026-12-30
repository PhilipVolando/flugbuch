import { variantName } from './model'

export type Lookup =
  | { status: 'found'; manufacturer: string; type: string; icaoType: string }
  | { status: 'unknown' }
  | { status: 'offline' }

/** Fragt den Typ zu einer Kennung bei adsbdb.com ab. Übertragen wird nur die Kennung. */
export async function lookupAircraft(registration: string): Promise<Lookup> {
  try {
    const res = await fetch(
      `https://api.adsbdb.com/v0/aircraft/${encodeURIComponent(registration)}`,
      { signal: AbortSignal.timeout(8000) },
    )
    if (res.status === 404 || res.status === 400) return { status: 'unknown' }
    if (!res.ok) return { status: 'offline' }
    const a = (await res.json())?.response?.aircraft
    if (!a?.type) return { status: 'unknown' }
    return {
      status: 'found',
      manufacturer: String(a.manufacturer ?? ''),
      type: variantName(String(a.type)),
      icaoType: String(a.icao_type ?? ''),
    }
  } catch {
    return { status: 'offline' }
  }
}
