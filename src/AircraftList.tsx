import { useState, type FormEvent } from 'react'
import { saveAircraft } from './db'
import type { Aircraft } from './model'
import { syncSoon } from './sync'

function AircraftForm({ aircraft, onClose }: { aircraft: Aircraft; onClose: () => void }) {
  const [a, setA] = useState(aircraft)
  async function submit(e: FormEvent) {
    e.preventDefault()
    await saveAircraft({ ...a, icaoType: a.icaoType.trim().toUpperCase(), manufacturer: a.manufacturer.trim(), type: a.type.trim() })
    syncSoon()
    onClose()
  }
  return (
    <form className="card" onSubmit={submit}>
      <h2>{a.registration}</h2>
      <div className="grid">
        <label className="field"><span>Typ (ICAO)</span>
          <input required value={a.icaoType} autoCapitalize="characters" onChange={e => setA({ ...a, icaoType: e.target.value })} />
        </label>
        <label className="field"><span>Hersteller</span>
          <input value={a.manufacturer} onChange={e => setA({ ...a, manufacturer: e.target.value })} />
        </label>
        <label className="field"><span>Modell</span>
          <input value={a.type} onChange={e => setA({ ...a, type: e.target.value })} />
        </label>
      </div>
      <button className="primary wide">Speichern</button>
      <button type="button" className="wide" onClick={onClose}>Abbrechen</button>
    </form>
  )
}

export function AircraftList({ aircraft }: { aircraft: Aircraft[] }) {
  const [editing, setEditing] = useState('')
  return (
    <>
      <header><h1>Flugzeuge</h1></header>
      {aircraft.length === 0 &&
        <p className="hint">Flugzeuge erscheinen hier, sobald du den ersten Flug mit ihrer Kennung speicherst.</p>}
      <ul className="list">
        {aircraft.map(a => (
          <li key={a.id}>
            {editing === a.id
              ? <AircraftForm aircraft={a} onClose={() => setEditing('')} />
              : <button onClick={() => setEditing(a.id)}>
                  <span>
                    <strong>{a.registration}{a.fstd && ' (Simulator)'}</strong>
                    <small>{[a.manufacturer, a.type].filter(Boolean).join(' ')}</small>
                  </span>
                  <span className="time">{a.icaoType}</span>
                </button>}
          </li>
        ))}
      </ul>
    </>
  )
}
