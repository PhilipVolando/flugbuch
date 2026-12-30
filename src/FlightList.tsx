import { useState, type ChangeEvent } from 'react'
import { importCalendar } from './calendar'
import { syncSoon } from './sync'
import { blockTime, formatMinutes, roles, showDate, totals, type Aircraft, type Defaults, type Flight } from './model'

export function FlightList({ flights, aircraft, defaults, onOpen, onNew }: {
  flights: Flight[]
  aircraft: Aircraft[]
  defaults: Defaults
  onOpen: (f: Flight) => void
  onNew: () => void
}) {
  const byId = new Map(aircraft.map(a => [a.id, a]))
  const t = totals(flights)
  const drafts = flights.filter(f => f.draft).reverse()
  const [message, setMessage] = useState('')

  async function importFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const { found, saved } = await importCalendar(await file.text())
      syncSoon()
      setMessage(`Flüge im Kalender: ${found}. Neue oder geänderte Entwürfe: ${saved}.`)
    } catch (err) {
      setMessage((err as Error).message)
    }
  }
  const hidden = defaults.hidden ?? []
  const summary = [
    ['Gesamt', formatMinutes(t.total)], ['Nacht', formatMinutes(t.night)],
    ...[...roles, ['ifr', 'IFR'] as const].filter(([key]) => !hidden.includes(key))
      .map(([key, label]) => [label, formatMinutes(t[key])]),
    ['Simulator', formatMinutes(t.fstd)], ['Landungen', String(t.landings)],
  ]
  return (
    <>
      <header>
        <h1>Flüge</h1>
        <button className="primary" onClick={onNew}>Neuer Eintrag</button>
      </header>
      <dl className="totals">
        {summary.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      <label className="button wide">
        Kalender importieren (.ics)
        <input type="file" accept=".ics,text/calendar" onChange={importFile} />
      </label>
      {message && <p role="status">{message}</p>}
      {drafts.length > 0 && <>
        <h2>Entwürfe aus dem Kalender</h2>
        <ul className="list drafts">
          {drafts.map(f => (
            <li key={f.id}>
              <button onClick={() => onOpen(f)}>
                <span>
                  <strong>{f.dep} – {f.arr}</strong>
                  <small>{showDate(f.date)} · {f.flightNumber} · {f.draft?.registration} {f.draft?.type}</small>
                </span>
                <span className="time">{formatMinutes(blockTime(f.off, f.on) ?? 0)}</span>
              </button>
            </li>
          ))}
        </ul>
        <h2>Bestätigte Flüge</h2>
      </>}
      {flights.length === 0 && <p className="hint">Noch keine Einträge.</p>}
      <ul className="list">
        {flights.filter(f => !f.draft).map(f => {
          const a = byId.get(f.aircraftId)
          return (
            <li key={f.id}>
              <button onClick={() => onOpen(f)}>
                <span>
                  <strong>{f.kind === 'fstd' ? 'Simulator' : `${f.dep} – ${f.arr}`}</strong>
                  <small>
                    {showDate(f.date)} · {f.flightNumber && `${f.flightNumber} · `}{`${a?.registration ?? ''} ${a?.icaoType || a?.type || 'Typ fehlt'}`}
                  </small>
                </span>
                <span className="time">{formatMinutes(f.total)}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </>
  )
}
