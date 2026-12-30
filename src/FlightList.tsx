import { useState, type ChangeEvent } from 'react'
import { importCalendar } from './calendar'
import { syncSoon } from './sync'
import { blockTime, dutyTypes, formatMinutes, roles, showDate, totals, type Aircraft, type Defaults, type Flight } from './model'

const title = (f: Flight) =>
  f.kind === 'flight' ? `${f.dep} – ${f.arr}`
    : f.kind === 'fstd' ? 'Simulator' : dutyTypes.find(([key]) => key === f.dutyType)?.[1] ?? 'Duty'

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
      setMessage(`Flights in calendar: ${found}. New or changed drafts: ${saved}.`)
    } catch (err) {
      setMessage((err as Error).message)
    }
  }
  const hidden = defaults.hidden ?? []
  const summary = [
    ['Total', formatMinutes(t.total)], ['Night', formatMinutes(t.night)],
    ...[...roles, ['ifr', 'IFR'] as const].filter(([key]) => !hidden.includes(key))
      .map(([key, label]) => [label, formatMinutes(t[key])]),
    ['Simulator', formatMinutes(t.fstd)], ['Landings', String(t.landings)],
  ]
  return (
    <>
      <header>
        <h1>Flights</h1>
        <button className="primary" onClick={onNew}>New entry</button>
      </header>
      <dl className="totals">
        {summary.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      <label className="button wide">
        Import calendar (.ics)
        <input type="file" accept=".ics,text/calendar" onChange={importFile} />
      </label>
      {message && <p role="status">{message}</p>}
      {drafts.length > 0 && <>
        <h2>Drafts from calendar</h2>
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
        <h2>Confirmed entries</h2>
      </>}
      {flights.length === 0 && <p className="hint">No entries yet.</p>}
      <ul className="list">
        {flights.filter(f => !f.draft).map(f => {
          const a = byId.get(f.aircraftId)
          return (
            <li key={f.id}>
              <button onClick={() => onOpen(f)}>
                <span>
                  <strong>{title(f)}</strong>
                  <small>
                    {showDate(f.date)} · {f.flightNumber && `${f.flightNumber} · `}{f.kind === 'duty' ? `${f.off} – ${f.on} UTC` : `${a?.registration ?? ''} ${a?.icaoType || 'type missing'}`}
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
