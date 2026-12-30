import { useState } from 'react'
import { showDate, type Flight } from './model'
import { colleagues } from './stats'

export function CrewView({ flights, ownName }: { flights: Flight[]; ownName: string }) {
  const [search, setSearch] = useState('')
  const all = colleagues(flights, ownName)
  const found = all.filter(p => p.name.toLowerCase().includes(search.trim().toLowerCase()))
  return (
    <>
      <header><h1>Crew</h1></header>
      {all.length === 0
        ? <p className="hint">Hier erscheint, mit wem du geflogen bist, sobald du Flüge mit Crew bestätigt hast.</p>
        : <label className="field"><span>Name suchen</span>
            <input type="search" value={search} onChange={e => setSearch(e.target.value)} />
          </label>}
      {!ownName && all.length > 0 &&
        <p className="hint">Trag unter Mehr &gt; Standards deinen Namen ein, dann erscheinst du hier nicht selbst.</p>}
      <ul className="people">
        {found.map(p => (
          <li key={p.name}>
            <details className="card">
              <summary>
                <span><strong>{p.name}</strong><small>{p.positions.join(', ')} · zuletzt {showDate(p.flights[0].date)}</small></span>
                <span className="time">{p.flights.length} {p.flights.length === 1 ? 'Flug' : 'Flüge'}</span>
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
