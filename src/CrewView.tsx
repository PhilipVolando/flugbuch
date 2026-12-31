import { useState } from 'react'
import { isCabin, showDate, type Flight } from './model'
import { colleagues } from './stats'
import { Segments } from './ui'

export function CrewView({ flights, ownName }: { flights: Flight[]; ownName: string }) {
  const [search, setSearch] = useState('')
  const [group, setGroup] = useState<'cockpit' | 'cabin'>('cockpit')
  const all = colleagues(flights, ownName)
  const found = all.filter(p => p.name.toLowerCase().includes(search.trim().toLowerCase()))
  const cabin = found.filter(p => p.positions.length > 0 && p.positions.every(isCabin))
  const cockpit = found.filter(p => !cabin.includes(p))
  const shown = group === 'cabin' ? cabin : cockpit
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
          <li key={p.name}>
            <details className="card">
              <summary>
                <span><strong>{p.name}</strong><small>{p.positions.join(', ')} · last flown {showDate(p.flights[0].date)}</small></span>
                <span className="time">{p.flights.length} {p.flights.length === 1 ? 'flight' : 'flights'}</span>
              </summary>
              <ul>
                {p.flights.map(f => <li key={f.id}>{showDate(f.date)} · {f.flightNumber} {f.dep} – {f.arr}</li>)}
              </ul>
            </details>
          </li>
        ))}
      </ul>
    </>
  )
}
