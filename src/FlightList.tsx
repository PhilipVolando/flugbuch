import { Fragment, useEffect, useRef, useState, type PointerEvent } from 'react'
import type { Gap } from './autoExpenses'
import { GapSheet } from './GapSheet'
import { RecencyCard } from './RecencyCard'
import { blockTime, endOf, formatMinutes, isPositioning, roles, showDate, totals, type Aircraft, type Defaults, type Flight, type Track } from './model'
import { belongs } from './track'
import { Icon } from './ui'

const weekday = (date: string) =>
  new Date(`${date}T00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })

export function byMonth(flights: Flight[]) {
  const months = new Map<string, Flight[]>()
  for (const f of flights) {
    const month = f.date.slice(0, 7)
    const list = months.get(month)
    if (list) list.push(f)
    else months.set(month, [f])
  }
  return months
}

/** Kennung und Typ des Flugzeugs für die Zeile. */
export function planeOf(f: Flight, aircraft: Map<string, Aircraft>) {
  if (f.draft) return `${f.draft.registration} ${f.draft.type}`.trim()
  const a = aircraft.get(f.aircraftId)
  return `${a?.registration ?? ''} ${a?.icaoType || 'type missing'}`.trim()
}

type Status = 'done' | 'missing' | 'upcoming'

/** Eine Zeile im Flugbuch: Tag, Strecke mit Zeiten, Flugzeug und Dauer. Langes Drücken oder Rechtsklick öffnet das Menü, falls es eines gibt. */
export function Row({ flight: f, status, plane, tracked, onOpen, onMenu }: {
  flight: Flight
  status: Status
  plane: string
  tracked: boolean
  onOpen: (f: Flight) => void
  onMenu?: (f: Flight) => void
}) {
  const press = useRef({ timer: 0, x: 0, y: 0, held: false })
  const cancel = () => clearTimeout(press.current.timer)
  useEffect(() => cancel, [])
  const menu = () => {
    cancel()
    if (!onMenu || press.current.held || f.kind !== 'flight') return
    press.current.held = true // das Loslassen danach öffnet den Eintrag nicht
    onMenu(f)
  }
  const start = (e: PointerEvent) => {
    cancel()
    press.current = { x: e.clientX, y: e.clientY, held: false, timer: e.button === 0 ? window.setTimeout(menu, 500) : 0 }
  }
  const time = formatMinutes(f.draft ? blockTime(f.off, f.on) ?? 0 : f.total)
  const state = { done: 'completed', missing: 'times missing', upcoming: 'upcoming' }[status]
  return (
    <li className={status}>
      <button aria-label={`${showDate(f.date)}, ${f.kind === 'flight' ? `${f.dep} to ${f.arr}` : 'Simulator'}, ${time}, ${state}${tracked ? ', flight track available' : ''}`}
        onClick={() => { if (!press.current.held) onOpen(f); press.current.held = false }}
        onPointerDown={start} onPointerUp={cancel} onPointerCancel={cancel} onPointerLeave={cancel}
        onPointerMove={e => { if (Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > 10) cancel() }}
        onContextMenu={e => { if (onMenu && f.kind === 'flight') { e.preventDefault(); menu() } }}>
        <span className="day"><b>{f.date.slice(8)}</b><small>{weekday(f.date)}</small></span>
        <span className="grow">
          {f.kind === 'flight'
            ? <span className="route">
                <span><strong>{f.dep}</strong><small>{f.off}</small></span>
                <i />
                <span><strong>{f.arr}</strong><small>{f.on}{f.on < f.off && ' +1'}</small></span>
              </span>
            : <strong>{['Simulator', ...(f.checks ?? []).map(c => c.toUpperCase())].join(' · ')}</strong>}
          <small className="plane">{[f.flightNumber, plane].filter(Boolean).join(' · ')}</small>
        </span>
        {status === 'missing' ? <span className="tag">Add times</span> : tracked
          ? <span className="proof"><span className="time">{time}</span><small>Track<Icon name="track" /></small></span>
          : <span className="time">{time}</span>}
      </button>
    </li>
  )
}

/** Positionierung als schmale graue Zeile, ohne Dauer. */
function PositioningRow({ flight: f, onOpen }: { flight: Flight; onOpen: (f: Flight) => void }) {
  return (
    <li className="positioning">
      <button onClick={() => onOpen(f)}>
        <span className="day">{f.date.slice(8)}</span>
        <span className="grow">{f.dep} – {f.arr} · {f.off} – {f.on}{f.on < f.off && ' +1'}</span>
        <small>Positioning</small>
      </button>
    </li>
  )
}

function Menu({ flight: f, onClose, onOpen, onReturn }: {
  flight: Flight
  onClose: () => void
  onOpen: (f: Flight) => void
  onReturn: (f: Flight) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="menu-title" onClose={onClose}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div>
        <h2 id="menu-title">{f.dep} – {f.arr}, {showDate(f.date)}</h2>
        <button className="primary wide" onClick={() => { onClose(); onReturn(f) }}>Add return flight {f.arr} – {f.dep}</button>
        <button className="wide" onClick={() => { onClose(); onOpen(f) }}>Edit</button>
        <button className="wide" onClick={onClose}>Cancel</button>
      </div>
    </dialog>
  )
}

const preview = 3 // so viele bevorstehende Flüge stehen ausgeklappt da

export function FlightList({ flights, positioning, gaps, onPosition, tracks, aircraft, defaults, onOpen, onNew, onReturn }: {
  flights: Flight[]
  positioning: Flight[] // stehen dazwischen, zählen aber nirgends mit
  gaps: Gap[]
  onPosition: (f: Flight) => void
  tracks?: Map<string, Track>
  aircraft: Aircraft[]
  defaults: Defaults
  onOpen: (f: Flight) => void
  onNew: () => void
  onReturn: (f: Flight) => void
}) {
  const [all, setAll] = useState(false)
  const [menu, setMenu] = useState<Flight | null>(null)
  const [asked, setAsked] = useState<Gap | null>(null)
  const byId = new Map(aircraft.map(a => [a.id, a]))
  const entries = flights.filter(f => !f.draft)
  const drafts = flights.filter(f => f.draft).reverse()
  const now = new Date().toISOString().slice(0, 16)
  const missing = drafts.filter(f => endOf(f) <= now)
  const upcoming = drafts.filter(f => endOf(f) > now)
  const at = (f: Flight) => f.date + f.off
  const withPositioning = (list: Flight[], past: boolean) => {
    const extra = positioning.filter(f => endOf(f) <= now === past)
    return extra.length ? [...list, ...extra].sort((a, b) => at(a).localeCompare(at(b)) * (past ? -1 : 1)) : list
  }
  const coming = withPositioning(upcoming, false)
  const completed = withPositioning(entries, true)

  const rows = (list: Flight[], status: Status) => (
    <ul className="list">
      {list.map(f => {
        const gap = gaps.find(g => g.id === `gap-${f.id}`) // die Liste läuft rückwärts, der Weg hierher steht also darunter
        return <Fragment key={f.id}>
          {isPositioning(f) ? <PositioningRow flight={f} onOpen={onOpen} />
            : <Row flight={f} status={status} plane={planeOf(f, byId)} tracked={belongs(tracks?.get(f.id), f)} onOpen={onOpen} onMenu={setMenu} />}
          {gap && <li className="gap"><button onClick={() => setAsked(gap)}><span className="day">?</span><span className="grow">{gap.leg.dep} → {gap.leg.arr}<small>How did you get there?</small></span><Icon name="next" /></button></li>}
        </Fragment>
      })}
    </ul>
  )

  const t = totals(flights)
  const hidden = defaults.hidden ?? []
  const summary = [
    ...[...roles, ['ifr', 'IFR'] as const].filter(([key]) => !hidden.includes(key))
      .map(([key, label]) => [label, formatMinutes(t[key])]),
    ...(t.picus ? [['PICUS', formatMinutes(t.picus)]] : []),
    ['Night', formatMinutes(t.night)], ['Simulator', formatMinutes(t.fstd)], ['Take-offs', String(t.takeoffs)], ['Landings', String(t.landings)],
  ]
  return (
    <>
      <header>
        <h1>Flights</h1>
        <button className="primary" onClick={onNew}>New entry</button>
      </header>
      <details className="hero">
        <summary>
          <span><small>Total time</small><strong>{formatMinutes(t.total)}</strong></span>
          <span><small>Night</small><b>{formatMinutes(t.night)}</b></span>
          <span><small>Landings</small><b>{t.landings}</b></span>
          <Icon name="next" />
        </summary>
        <dl className="totals">
          {summary.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
      </details>
      <RecencyCard flights={flights} aircraft={aircraft} />
      {flights.length === 0 && <p className="hint">No entries yet.</p>}
      {missing.length > 0 && (
        <section className="status">
          <h2><i className="mark missing" />Flown, times missing<span>{missing.length}</span></h2>
          {rows(missing, 'missing')}
        </section>
      )}
      {coming.length > 0 && (
        <section className="status">
          <h2><i className="mark upcoming" />Upcoming<span>{upcoming.length}</span></h2>
          {[...byMonth(all ? coming : coming.slice(0, preview))].map(([month, list]) => (
            <div key={month}><h3>{showDate(month)}</h3>{rows(list, 'upcoming')}</div>
          ))}
          {coming.length > preview &&
            <button className="wide" onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${upcoming.length} upcoming flights`}</button>}
        </section>
      )}
      {completed.length > 0 && (
        <section className="status">
          <h2><i className="mark done" />Completed<span>{entries.length}</span></h2>
          {[...byMonth(completed)].map(([month, list]) => (
            <div key={month} className="month">
              <h3>{showDate(month)}<span>{formatMinutes(totals(list).total)}</span></h3>
              {rows(list, 'done')}
            </div>
          ))}
        </section>
      )}
      {asked && <GapSheet gap={asked} title={`${asked.leg.dep} → ${asked.leg.arr}`} onPosition={onPosition} onClose={() => setAsked(null)} />}
      {menu && <Menu flight={menu} onClose={() => setMenu(null)} onOpen={onOpen} onReturn={onReturn} />}
    </>
  )
}
