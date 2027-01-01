import { useState, type FormEvent } from 'react'
import { saveAircraft, saveFlight } from './db'
import { categories, operationOf, operations, variantName, type Aircraft, type Category, type Flight, type Operation } from './model'
import { syncSoon } from './sync'

function AircraftForm({ aircraft, operation, variants, flights, onClose }: {
  aircraft: Aircraft
  operation?: Operation
  variants: string[]
  flights: Flight[]
  onClose: () => void
}) {
  const [a, setA] = useState({ ...aircraft, type: variantName(aircraft.type), operation: aircraft.operation ?? operation })
  async function submit(e: FormEvent) {
    e.preventDefault()
    await saveAircraft({ ...a, icaoType: a.icaoType.trim().toUpperCase(), manufacturer: a.manufacturer.trim(), type: variantName(a.type) })
    const others = flights.filter(f => f.kind === 'flight' && !f.draft && f.aircraftId === a.id && f.operation !== a.operation)
    if (a.operation && others.length &&
        confirm(`Also change the operation of the ${others.length} existing flights with ${a.registration}?`))
      for (const f of others) await saveFlight({ ...f, operation: a.operation })
    syncSoon()
    onClose()
  }
  return (
    <form className="card" onSubmit={submit}>
      <h2>{a.registration}</h2>
      <div className="grid">
        <label className="field"><span>Type (ICAO)</span>
          <input required value={a.icaoType} autoCapitalize="characters" onChange={e => setA({ ...a, icaoType: e.target.value })} />
        </label>
        <label className="field"><span>Manufacturer</span>
          <input value={a.manufacturer} onChange={e => setA({ ...a, manufacturer: e.target.value })} />
        </label>
        <label className="field"><span>Model and variant</span>
          <input value={a.type} list="variants" placeholder="A330-900" onChange={e => setA({ ...a, type: e.target.value })} />
          <datalist id="variants">{variants.map(v => <option key={v} value={v} />)}</datalist>
        </label>
        {!a.fstd && <label className="field"><span>Category</span>
          <select value={a.category ?? 'aeroplane'} onChange={e => setA({ ...a, category: e.target.value as Category })}>
            {categories.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>}
        {!a.fstd && a.category !== 'sailplane' && <label className="field"><span>Operation</span>
          <select value={a.operation ?? ''} onChange={e => setA({ ...a, operation: (e.target.value || undefined) as Operation | undefined })}>
            {!a.operation && <option value="">Please select</option>}
            {operations.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>}
      </div>
      <button className="primary wide">Save</button>
      <button type="button" className="wide" onClick={onClose}>Cancel</button>
    </form>
  )
}

export function AircraftList({ aircraft, flights }: { aircraft: Aircraft[]; flights: Flight[] }) {
  const operation = (a: Aircraft) => a.fstd ? undefined : operationOf(a.id, a.icaoType, aircraft, flights)
  // Varianten, die bei eigenen Flugzeugen desselben Typs schon vorkommen.
  const variants = (a: Aircraft) =>
    [...new Set(aircraft.filter(x => x.icaoType === a.icaoType && x.type).map(x => variantName(x.type)))].sort()
  const [editing, setEditing] = useState('')
  return (
    <>
      <header><h1>Aircraft</h1></header>
      {aircraft.length === 0 &&
        <p className="hint">Aircraft appear here once you save the first flight with their registration.</p>}
      <ul className="list">
        {aircraft.map(a => (
          <li key={a.id}>
            {editing === a.id
              ? <AircraftForm aircraft={a} operation={operation(a)} variants={variants(a)} flights={flights} onClose={() => setEditing('')} />
              : <button onClick={() => setEditing(a.id)}>
                  <span>
                    <strong>{a.registration}{a.fstd && ' (simulator)'}</strong>
                    <small>{[[a.manufacturer, variantName(a.type)].filter(Boolean).join(' '), operations.find(([key]) => key === operation(a))?.[1]].filter(Boolean).join(' · ')}</small>
                  </span>
                  <span className="time">{a.icaoType}</span>
                </button>}
          </li>
        ))}
      </ul>
    </>
  )
}
