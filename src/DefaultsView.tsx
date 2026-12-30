import { useState, type FormEvent } from 'react'
import { saveDefaults } from './db'
import { syncSoon } from './sync'
import { loadAirports, toIcao } from './night'
import { defaultPostFlight, optionalFields, roles, type Defaults, type Optional, type Role } from './model'

export function DefaultsView({ defaults }: { defaults: Defaults }) {
  const [d, setD] = useState(defaults)
  const [saved, setSaved] = useState(false)
  const set = (patch: Partial<Defaults>) => { setD({ ...d, ...patch }); setSaved(false) }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const airports = await loadAirports().catch(() => undefined)
    await saveDefaults({
      ...d,
      flightNumber: d.flightNumber.trim().toUpperCase(),
      ownName: (d.ownName ?? '').trim(),
      homeBase: toIcao(d.homeBase ?? '', airports),
      type: '', registration: '', dep: '', arr: '',
    })
    syncSoon()
    setSaved(true)
  }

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
          <label className="field"><span>Flight number</span>
            <input value={d.flightNumber} autoCapitalize="characters" autoCorrect="off" spellCheck={false}
              onChange={e => set({ flightNumber: e.target.value })} />
          </label>
        </div>
      </section>
      <section className="card">
        <h2>Duty limits</h2>
        <label className="field"><span>Post-flight duty (minutes)</span>
          <input type="number" min="0" inputMode="numeric" value={d.postFlight ?? defaultPostFlight}
            onChange={e => set({ postFlight: Math.max(0, Math.trunc(Number(e.target.value))) })} />
        </label>
      </section>
      <section className="card">
        <h2>Visible fields</h2>
        <div className="checks">
          {optionalFields.map(([key, label]) => (
            <label key={key}>
              <input type="checkbox" checked={!hidden.includes(key)} onChange={() => toggle(key)} /> {label}
            </label>
          ))}
        </div>
      </section>
      <button className="primary wide">Save</button>
      {saved && <p role="status">Saved.</p>}
    </form>
  )
}
