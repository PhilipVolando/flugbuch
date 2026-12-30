import { useState, type FormEvent } from 'react'
import { saveDefaults } from './db'
import { syncSoon } from './sync'
import { loadAirports, toIcao } from './night'
import { cleanRegistration, optionalFields, roles, type Defaults, type Optional, type Role } from './model'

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
      registration: cleanRegistration(d.registration),
      ownName: (d.ownName ?? '').trim(),
      type: d.type.trim().toUpperCase(),
      dep: toIcao(d.dep, airports),
      arr: toIcao(d.arr, airports),
    })
    syncSoon()
    setSaved(true)
  }

  const hidden = d.hidden ?? []
  const toggle = (key: Optional) =>
    set({ hidden: hidden.includes(key) ? hidden.filter(k => k !== key) : [...hidden, key] })

  const text = (label: string, key: 'flightNumber' | 'type' | 'registration' | 'dep' | 'arr') => (
    <label className="field"><span>{label}</span>
      <input value={d[key]} autoCorrect="off" spellCheck={false} onChange={e => set({ [key]: e.target.value })} />
    </label>
  )

  return (
    <form onSubmit={submit}>
      <header><h1>Standardwerte</h1></header>
      <p>Neue Flüge starten mit diesen Werten. Du kannst sie in jedem Eintrag ändern.</p>
      <div className="grid">
        <label className="field"><span>Funktion</span>
          <select value={d.role} onChange={e => set({ role: e.target.value as Role | '' })}>
            <option value="">Keine</option>
            {roles.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        {text('Flugnummer', 'flightNumber')}
        {text('Flugzeugtyp (ICAO)', 'type')}
        {text('Kennung', 'registration')}
        {text('Abflughafen (ICAO)', 'dep')}
        {text('Zielflughafen (ICAO)', 'arr')}
      </div>
      <label className="field"><span>Dein Name (erscheint dann nicht in der Crew-Liste)</span>
        <input value={d.ownName ?? ''} placeholder="Vorname Nachname" onChange={e => set({ ownName: e.target.value })} />
      </label>
      <h2>Angezeigte Felder</h2>
      <div className="checks">
        {optionalFields.map(([key, label]) => (
          <label key={key}>
            <input type="checkbox" checked={!hidden.includes(key)} onChange={() => toggle(key)} /> {label}
          </label>
        ))}
      </div>
      <button className="primary wide">Speichern</button>
      {saved && <p role="status">Gespeichert.</p>}
    </form>
  )
}
