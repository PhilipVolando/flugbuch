import { useState, type ChangeEvent } from 'react'
import { importCalendar } from './calendar'
import { syncSoon } from './sync'
import { blockTime, formatMinutes, roles, showDate, totals, type Aircraft, type Defaults, type Flight } from './model'
import { Segments } from './ui'

const weekday = (date: string) =>
  new Date(`${date}T00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })

function byMonth(flights: Flight[]) {
  const months = new Map<string, Flight[]>()
  for (const f of flights) {
    const month = f.date.slice(0, 7)
    const list = months.get(month)
    if (list) list.push(f)
    else months.set(month, [f])
  }
  return months
}

/** Eine Zeile im Flugbuch: Tag, Strecke mit Zeiten, Flugzeug und Dauer. */
function Row({ flight: f, plane, onOpen }: { flight: Flight; plane: string; onOpen: (f: Flight) => void }) {
  return (
    <li>
      <button onClick={() => onOpen(f)} aria-label={`${showDate(f.date)}, ${f.kind === 'flight' ? `${f.dep} to ${f.arr}` : 'Simulator'}, ${formatMinutes(f.draft ? blockTime(f.off, f.on) ?? 0 : f.total)}`}>
        <span className="day"><b>{f.date.slice(8)}</b><small>{weekday(f.date)}</small></span>
        <span className="grow">
          {f.kind === 'flight'
            ? <span className="route">
                <span><strong>{f.dep}</strong><small>{f.off}</small></span>
                <i />
                <span><strong>{f.arr}</strong><small>{f.on}{f.on < f.off && ' +1'}</small></span>
              </span>
            : <strong>Simulator</strong>}
          <small className="plane">{[f.flightNumber, plane].filter(Boolean).join(' · ')}</small>
        </span>
        <span className="time">{formatMinutes(f.draft ? blockTime(f.off, f.on) ?? 0 : f.total)}</span>
      </button>
    </li>
  )
}

export function FlightList({ flights, aircraft, defaults, onOpen, onNew }: {
  flights: Flight[]
  aircraft: Aircraft[]
  defaults: Defaults
  onOpen: (f: Flight) => void
  onNew: () => void
}) {
  const [view, setView] = useState<'logbook' | 'planned'>('logbook')
  const [message, setMessage] = useState('')
  const byId = new Map(aircraft.map(a => [a.id, a]))
  const entries = flights.filter(f => !f.draft)
  const drafts = flights.filter(f => f.draft).reverse()
  const now = new Date().toISOString().slice(0, 16).replace('T', '')
  const due = drafts.filter(f => f.date + f.off <= now)
  const upcoming = drafts.filter(f => f.date + f.off > now)
  const months = byMonth(entries)

  async function importFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const { found, saved } = await importCalendar(await file.text())
      syncSoon()
      setMessage(`Flights and duties in calendar: ${found}. New or changed: ${saved}.`)
    } catch (err) {
      setMessage((err as Error).message)
    }
  }

  const planeOf = (f: Flight) => {
    if (f.draft) return `${f.draft.registration} ${f.draft.type}`.trim()
    const a = byId.get(f.aircraftId)
    return `${a?.registration ?? ''} ${a?.icaoType || 'type missing'}`.trim()
  }
  const rows = (list: Flight[]) =>
    <ul className="list">{list.map(f => <Row key={f.id} flight={f} plane={planeOf(f)} onOpen={onOpen} />)}</ul>

  const t = totals(flights)
  const hidden = defaults.hidden ?? []
  const summary = [
    ...[...roles, ['ifr', 'IFR'] as const].filter(([key]) => !hidden.includes(key))
      .map(([key, label]) => [label, formatMinutes(t[key])]),
    ['Night', formatMinutes(t.night)], ['Simulator', formatMinutes(t.fstd)], ['Landings', String(t.landings)],
  ]
  return (
    <>
      <header>
        <h1>Flights</h1>
        <button className="primary" onClick={onNew}>New entry</button>
      </header>
      <Segments label="View" value={view} onChange={setView}
        items={[['logbook', 'Logbook'], ['planned', drafts.length ? `Planned (${drafts.length})` : 'Planned']]} />

      {view === 'logbook' && <>
        {due.length > 0 && (
          <button className="notice" onClick={() => setView('planned')}>
            <span>{due.length} {due.length === 1 ? 'flight' : 'flights'} to confirm</span><b>Review</b>
          </button>
        )}
        <section className="hero">
          <p><small>Total time</small><strong>{formatMinutes(t.total)}</strong></p>
          <dl className="totals">
            {summary.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
        </section>
        {entries.length === 0 && <p className="hint">No entries yet.</p>}
        {[...months].map(([month, list]) => (
          <section key={month} className="month">
            <h2>{showDate(month)}<span>{formatMinutes(totals(list).total)}</span></h2>
            {rows(list)}
          </section>
        ))}
      </>}

      {view === 'planned' && <>
        {drafts.length === 0 && <p className="hint">No planned flights. They appear here from your calendar.</p>}
        {due.length > 0 && <section><h2>To confirm</h2>{rows(due)}</section>}
        {[...byMonth(upcoming)].map(([month, list]) => (
          <section key={month}><h2>Upcoming, {showDate(month)}</h2>{rows(list)}</section>
        ))}
        <label className="button wide">
          Import calendar (.ics)
          <input type="file" accept=".ics,text/calendar" onChange={importFile} />
        </label>
        {message && <p role="status">{message}</p>}
      </>}
    </>
  )
}
