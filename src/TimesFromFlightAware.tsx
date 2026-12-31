import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { clock, manualLimit, matching, requestKey, withinReach, type Result } from './actualTimes'
import { db } from './db'
import { aircraftKey, type Flight } from './model'
import { readActualTimes, requestActualTimes, syncSoon } from './sync'

const problems: Record<string, string> = {
  key: 'FlightAware does not accept the key. Please check the secret FLIGHTAWARE_KEY in your private repository.',
  limit: 'Too many requests to FlightAware. Please try again in a minute.',
  range: 'FlightAware has no data for this date.',
}

const ASKED = 'flightaware-asked'
/** Merkt sich eine eigene Abfrage auf diesem Gerät oder meldet, wann die nächste möglich ist. */
function countRequest() {
  let asked: number[] = []
  try { asked = JSON.parse(localStorage.getItem(ASKED) ?? '[]') } catch { /* unlesbar: neu zählen */ }
  const { recent, wait } = manualLimit(asked, Date.now())
  if (wait) throw new Error(`Only 3 requests within 5 minutes. Please try again in ${Math.ceil(wait / 60_000)} min.`)
  localStorage.setItem(ASKED, JSON.stringify([...recent, Date.now()]))
}

/** Vorschlag mit tatsächlichen Blockzeiten von FlightAware. Übernommen wird nur, was angetippt wird. */
export function ActualTimes({ flight, registration, onUse, onRegistration }: {
  flight: Flight
  registration: string
  onUse: (times: { off: string; on: string }) => void
  onRegistration: (registration: string) => void
}) {
  const connected = useLiveQuery(async () => Boolean(await db.connection.get('github')))
  const [result, setResult] = useState<Result>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const request = useRef<AbortController>(undefined)
  const key = requestKey(flight)
  const usable = Boolean(connected && key && withinReach(flight.date, Date.now()))

  // Liegt schon ein Ergebnis vor, erscheint es ohne Knopfdruck.
  useEffect(() => {
    setResult(undefined)
    setError('')
    setBusy(false)
    if (!usable || !key) return
    let current = true
    readActualTimes().then(all => { if (current) setResult(old => old ?? all[key]) }, () => {})
    return () => { current = false; request.current?.abort() }
  }, [key, usable])

  if (!usable || !key) return null

  async function load(name: string) {
    const control = new AbortController()
    request.current = control
    setBusy(true)
    setError('')
    try {
      countRequest()
      const next = await requestActualTimes(name, control.signal)
      if (!control.signal.aborted) setResult(next)
      syncSoon() // übernimmt eine mitgelieferte Flugspur
    } catch (e) {
      if (!control.signal.aborted) setError((e as Error).message)
    }
    if (!control.signal.aborted) setBusy(false)
  }

  const found = matching(result, flight.dep)
  const off = found ? clock(found.off) : ''
  const on = found ? clock(found.on) : ''
  const used = off === flight.off && on === flight.on
  const problem = error || (result?.error ? problems[result.error] ?? 'FlightAware cannot be reached right now.' : '')
  return (
    <div className="actual">
      {found && <>
        <p><span>FlightAware: <strong>{off || '–'} – {on || '–'}</strong></span>
          {off && on && !used && <button type="button" className="link" onClick={() => onUse({ off, on })}>Use times</button>}</p>
        {found.registration && aircraftKey(found.registration) !== aircraftKey(registration) &&
          <p><span>Aircraft: <strong>{found.registration}</strong></span>
            <button type="button" className="link" onClick={() => onRegistration(found.registration)}>Use registration</button></p>}
        {found.cancelled && <p className="hint">FlightAware shows this flight as cancelled.</p>}
        {found.diverted && <p className="hint">This flight was diverted. Please enter times and destination yourself.</p>}
        {!found.cancelled && !found.diverted && (!off || !on) && <p className="hint">Not all times are available. The flight may still be under way.</p>}
        {found.off && found.off === found.scheduledOff && <p className="hint">Off-block equals the scheduled time. Please check it.</p>}
      </>}
      {result && !found && !problem && <p className="hint">FlightAware has no matching flight.</p>}
      {problem && <p className="hint" role="alert">{problem}</p>}
      <button type="button" className="link" disabled={busy} onClick={() => void load(key)}>
        {busy ? 'Asking FlightAware, about a minute …' : result ? 'Ask FlightAware again' : 'Get times from FlightAware'}</button>
    </div>
  )
}
