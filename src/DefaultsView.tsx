import { useState, type FormEvent } from 'react'
import { saveDefaults } from './db'
import { syncSoon } from './sync'
import { cleanRegistration, roles, type Defaults, type Role } from './model'

export function DefaultsView({ defaults }: { defaults: Defaults }) {
  const [d, setD] = useState(defaults)
  const [saved, setSaved] = useState(false)
  const set = (patch: Partial<Defaults>) => { setD({ ...d, ...patch }); setSaved(false) }

  async function submit(e: FormEvent) {
    e.preventDefault()
    await saveDefaults({
      ...d,
      flightNumber: d.flightNumber.trim().toUpperCase(),
      registration: cleanRegistration(d.registration),
      type: d.type.trim().toUpperCase(),
      dep: d.dep.trim().toUpperCase(),
      arr: d.arr.trim().toUpperCase(),
    })
    syncSoon()
    setSaved(true)
  }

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
        {text('Abflughafen', 'dep')}
        {text('Zielflughafen', 'arr')}
      </div>
      <button className="primary wide">Speichern</button>
      {saved && <p role="status">Gespeichert.</p>}
    </form>
  )
}
