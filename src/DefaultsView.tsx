import { useState, type FormEvent } from 'react'
import { saveDefaults } from './db'
import { syncSoon } from './sync'
import { loadAirports, toIcao } from './night'
import { OperatorFields } from './OperatorValues'
import { RuleInfo } from './RuleInfo'
import { facilitiesOf, optionalFields, roles, type Aircraft, type Defaults, type Facility, type Optional, type Role } from './model'

export function DefaultsView({ defaults, aircraft }: { defaults: Defaults; aircraft: Aircraft[] }) {
  const [d, setD] = useState(defaults)
  const [saved, setSaved] = useState(false)
  const set = (patch: Partial<Defaults>) => { setD({ ...d, ...patch }); setSaved(false) }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const airports = await loadAirports().catch(() => undefined)
    await saveDefaults({
      ...d,
      ownName: (d.ownName ?? '').trim(),
      address: (d.address ?? '').trim(),
      licenceNumber: (d.licenceNumber ?? '').trim(),
      homeBase: toIcao(d.homeBase ?? '', airports),
      flightNumber: '', type: '', registration: '', dep: '', arr: '',
    })
    syncSoon()
    setSaved(true)
  }

  const facilities = facilitiesOf(d)
  const types = [...new Set([...Object.keys(facilities), ...aircraft.filter(a => a.operation === 'MP' && !a.fstd).map(a => a.icaoType)])].filter(Boolean).sort()
  const hidden = d.hidden ?? []
  const toggle = (key: Optional) =>
    set({ hidden: hidden.includes(key) ? hidden.filter(k => k !== key) : [...hidden, key] })

  return (
    <form onSubmit={submit}>
      <header><h1>Defaults</h1></header>
      <section className="card">
        <h2>You</h2>
        <label className="field"><span>Home base (ICAO)</span>
          <input value={d.homeBase ?? ''} placeholder="EDDF" autoCapitalize="characters" autoCorrect="off" spellCheck={false}
            onChange={e => set({ homeBase: e.target.value })} />
        </label>
        <p className="hint">Departure airport of new flights, and the basis for rest and FDP under Limits.</p>
        <label className="field"><span>Your name (left out of the crew list)</span>
          <input value={d.ownName ?? ''} placeholder="First name Last name" onChange={e => set({ ownName: e.target.value })} />
        </label>
        <label className="field"><span>Licence number</span>
          <input value={d.licenceNumber ?? ''} autoCorrect="off" spellCheck={false} onChange={e => set({ licenceNumber: e.target.value })} />
        </label>
        <label className="field"><span>Address</span>
          <textarea rows={2} value={d.address ?? ''} onChange={e => set({ address: e.target.value })} />
        </label>
        <p className="hint">Name, licence number and address are printed on the cover of the exported logbook.</p>
      </section>
      <section className="card">
        <h2>New flights</h2>
        <div className="grid">
          <label className="field"><span>Function</span>
            <select value={d.role} onChange={e => set({ role: e.target.value as Role | '' })}>
              <option value="">None</option>
              {roles.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
        </div>
      </section>
      <section className="card">
        <h2 className="with-info">Duty limits<RuleInfo rule="operator" /></h2>
        <OperatorFields value={d} onChange={set} />
      </section>
      <section className="card">
        <h2 className="with-info">Crew rest on board<RuleInfo rule="crew" /></h2>
        <p className="hint">Used for the maximum FDP when more than two pilots are on the crew list.</p>
        <div className="grid">
          {types.map(type => <label key={type} className="field"><span>{type}</span>
            <select value={facilities[type] ?? 0} onChange={e => set({ restFacilities: { ...d.restFacilities, [type]: Number(e.target.value) as Facility | 0 } })}>
              <option value={0}>None</option>
              <option value={1}>Class 1</option>
              <option value={2}>Class 2</option>
              <option value={3}>Class 3</option>
            </select>
          </label>)}
        </div>
      </section>
      <section className="card">
        <h2>Visible fields</h2>
        <div className="checks">
          {optionalFields.map(([key, label]) => (
            <label key={key}>
              <input type="checkbox" checked={!hidden.includes(key)} onChange={() => toggle(key)} /> {label}
            </label>
          ))}
          <label>
            <input type="checkbox" checked={Boolean(d.faa)} onChange={() => set({ faa: !d.faa })} /> FAA: solo and instrument time
          </label>
        </div>
      </section>
      <button className="primary wide">Save</button>
      {saved && <p role="status">Saved.</p>}
    </form>
  )
}
