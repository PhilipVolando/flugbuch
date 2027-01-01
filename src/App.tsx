import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { gapsOf } from './autoExpenses'
import { CrewView } from './CrewView'
import { db } from './db'
import { ExpiryNotice } from './ExpiryView'
import { FlightForm } from './FlightForm'
import { FlightList } from './FlightList'
import { LimitsView } from './LimitsView'
import { MoreView, type Page } from './MoreView'
import { StatsView } from './StatsView'
import { recalculateNight } from './nightTime'
import { startSync, syncSoon } from './sync'
import { noDefaults, isPositioning, returnFlight, type Flight } from './model'
import { Icon } from './ui'

type Tab = 'flights' | 'limits' | 'stats' | 'crew' | 'more'
const tabs: [Tab, string][] = [
  ['flights', 'Flights'], ['limits', 'Limits'], ['stats', 'Stats'], ['crew', 'Crew'], ['more', 'More'],
]

export function App() {
  const [tab, setTab] = useState<Tab>('flights')
  const [visit, setVisit] = useState(0) // erneutes Antippen eines Reiters führt zu dessen Anfang
  const [morePage, setMorePage] = useState<Page | null>(null)
  const [editing, setEditing] = useState<Flight | 'new' | 'duty' | null>(null)
  const [template, setTemplate] = useState<Flight>() // Vorlage für einen Rückflug
  const [saved, setSaved] = useState<{ text: string } | null>(null) // Bestätigung nach dem Speichern
  const scroll = useRef(0)
  const flights = useLiveQuery(async () =>
    (await db.flights.toArray())
      .filter(f => !f.deleted && !f.draft?.gone)
      .sort((a, b) => (b.date + b.off).localeCompare(a.date + a.off)))
  const aircraft = useLiveQuery(async () =>
    (await db.aircraft.orderBy('id').toArray()).filter(a => !a.deleted))

  const tracks = useLiveQuery(async () => new Map((await db.tracks.toArray()).map(t => [t.id, t])))
  const expiries = useLiveQuery(async () => (await db.expiries.toArray()).filter(e => !e.deleted))
  const noGaps = useLiveQuery(async () => (await db.expenses.toArray()).filter(e => e.kind === 'gap' && !e.deleted).map(e => e.id))
  const defaults = useLiveQuery(async () => (await db.defaults.get('defaults')) ?? noDefaults)

  useEffect(startSync, [])
  useEffect(() => {
    if (!saved) return
    const timer = setTimeout(() => setSaved(null), 5000)
    return () => clearTimeout(timer)
  }, [saved])
  useEffect(() => { recalculateNight().then(n => { if (n) syncSoon() }, () => {}) }, [])
  // Nach dem Schließen eines Eintrags geht es an derselben Stelle der Liste weiter.
  useLayoutEffect(() => { window.scrollTo(0, editing ? 0 : scroll.current) }, [editing])

  if (!flights || !aircraft || !defaults || !expiries) return null

  // Standby und andere Dienste stehen nur unter Limits, nicht im Logbuch.
  const logbook = flights.filter(f => f.kind !== 'duty')

  function open(entry: Flight | 'new' | 'duty', from?: Flight) {
    setTemplate(from)
    scroll.current = window.scrollY
    setEditing(entry)
  }

  function show(next: Tab, page: Page | null = null) {
    setTab(next)
    setMorePage(page)
    setVisit(visit + 1)
    window.scrollTo(0, 0)
  }

  return (
    <>
      {editing && (
        <FlightForm
          flight={typeof editing === 'string' ? null : editing}
          template={template}
          duty={editing === 'duty'}
          aircraft={aircraft}
          flights={logbook}
          legs={flights.filter(f => !f.draft && f.id !== (typeof editing === 'string' ? '' : editing.id) && (isPositioning(f) || f.operation === 'MP'))}
          defaults={defaults}
          expiries={expiries}
          onSaved={text => setSaved({ text })}
          onClose={() => setEditing(null)}
        />
      )}
      <div className="toast" role="status">
        {saved && !editing && <button onClick={() => setSaved(null)} aria-label={`Saved. ${saved.text}`}>
          <Icon name="done" /><span><strong>Saved</strong>{saved.text.split('\n').map(line => <small key={line}>{line}</small>)}</span>
        </button>}
      </div>
      <div className="app" hidden={Boolean(editing)}>
        <main key={visit}>
          {tab === 'flights' && <ExpiryNotice expiries={expiries} onOpen={() => show('more', 'expiries')} />}
          {tab === 'flights' &&
            <FlightList flights={logbook} tracks={tracks} aircraft={aircraft} defaults={defaults} onOpen={open}
              positioning={flights.filter(isPositioning)} gaps={gapsOf(flights, defaults.homeBase ?? '').filter(g => noGaps && !noGaps.includes(g.id))} onPosition={f => open('new', f)}
              onNew={() => open('new')} onReturn={f => open('new', returnFlight(f))} />}
          {tab === 'limits' && <LimitsView flights={flights} aircraft={aircraft} defaults={defaults} onOpen={open} onNew={() => open('duty')} />}
          {tab === 'stats' && <StatsView flights={logbook} aircraft={aircraft} />}
          {tab === 'crew' &&
            <CrewView flights={logbook.filter(f => f.kind === 'flight')} tracks={tracks} aircraft={aircraft} ownName={defaults.ownName ?? ''} onOpen={open} />}
          {tab === 'more' && <MoreView aircraft={aircraft} flights={logbook} roster={flights} defaults={defaults} expiries={expiries} start={morePage} onPosition={f => open('new', f)} />}
        </main>
        <nav aria-label="Main">
          <img src={`${import.meta.env.BASE_URL}volando-192.png`} alt="" />
          {tabs.map(([key, label]) => (
            <button key={key} aria-current={tab === key ? 'page' : undefined} onClick={() => show(key)}>
              <Icon name={key} />{label}
            </button>
          ))}
        </nav>
      </div>
    </>
  )
}
