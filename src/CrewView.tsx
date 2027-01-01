import { useLayoutEffect, useRef, useState } from 'react'
import { byMonth, planeOf, Row } from './FlightList'
import { isCabin, showDate, type Aircraft, type Flight, type Track } from './model'
import { colleagues } from './stats'
import { belongs } from './track'
import { Icon, Segments } from './ui'

const count = (n: number) => `${n} ${n === 1 ? 'flight' : 'flights'}`

export function CrewView({ flights, tracks, aircraft, ownName, onOpen }: {
  flights: Flight[]
  tracks?: Map<string, Track>
  aircraft: Aircraft[]
  ownName: string
  onOpen: (f: Flight) => void
}) {
  const [person, setPerson] = useState<string | null>(null) // Seite mit allen Flügen dieser Person
  const scroll = useRef(0)
  const [search, setSearch] = useState('')
  const [group, setGroup] = useState<'cockpit' | 'cabin'>('cockpit')
  const all = colleagues(flights, ownName)
  const found = all.filter(p => p.name.toLowerCase().includes(search.trim().toLowerCase()))
  const cabin = found.filter(p => p.positions.length > 0 && p.positions.every(isCabin))
  const cockpit = found.filter(p => !cabin.includes(p))
  const shown = group === 'cabin' ? cabin : cockpit
  const open = all.find(p => p.name.toLowerCase() === person)
  const byId = new Map(aircraft.map(a => [a.id, a]))
  const rows = (list: Flight[]) => (
    <ul className="list">
      {list.map(f => <Row key={f.id} flight={f} status="done" plane={planeOf(f, byId)} tracked={belongs(tracks?.get(f.id), f)} onOpen={onOpen} />)}
    </ul>
  )
  // Zurück aus der Seite einer Person geht es an derselben Stelle der Liste weiter.
  useLayoutEffect(() => { window.scrollTo(0, person ? 0 : scroll.current) }, [person])

  if (open)
    return (
      <>
        <button className="back" onClick={() => setPerson(null)}><Icon name="back" />Crew</button>
        <header>
          <div><h1>{open.name}</h1><small>{[...open.positions, count(open.flights.length)].join(' · ')}</small></div>
        </header>
        <section className="status">
          {[...byMonth(open.flights)].map(([month, list]) => (
            <div key={month} className="month"><h3>{showDate(month)}</h3>{rows(list)}</div>
          ))}
        </section>
      </>
    )
  return (
    <>
      <header><h1>Crew</h1></header>
      {all.length === 0
        ? <p className="hint">The people you have flown with appear here once you confirm flights with crew.</p>
        : <label className="field"><span>Search name</span>
            <input type="search" value={search} onChange={e => setSearch(e.target.value)} />
          </label>}
      {!ownName && all.length > 0 &&
        <p className="hint">Add your name under More &gt; Defaults to leave yourself out of this list.</p>}
      {all.length > 0 && <Segments label="Crew group" value={group} onChange={setGroup}
        items={[['cockpit', `Cockpit (${cockpit.length})`], ['cabin', `Cabin (${cabin.length})`]]} />}
      {all.length > 0 && shown.length === 0 &&
        <p className="hint">{search.trim() ? 'No one found here.' : 'No one yet. Names appear once you confirm flights with crew.'}</p>}
      <ul className="people">
        {shown.map(p => (
          <li key={p.name} className="person">
            <div className="who">
              <span><strong>{p.name}</strong><small>{[...p.positions, `last flown ${showDate(p.flights[0].date)}`].join(' · ')}</small></span>
              <span className="time">{count(p.flights.length)}</span>
            </div>
            {rows(p.flights.slice(0, 1))}
            {p.flights.length > 1 &&
              <button className="all" aria-label={`Show all ${p.flights.length} flights with ${p.name}`}
                onClick={() => { scroll.current = window.scrollY; setPerson(p.name.toLowerCase()) }}>
                Show all flights<Icon name="next" />
              </button>}
          </li>
        ))}
      </ul>
    </>
  )
}
