import { useEffect, useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { DateInput } from './DateInput'
import { db, saveExpense } from './db'
import {
  ALLOWANCE, categories, emptyCost, emptyTrip, inputMoney, noSettings, openTours, purposes, showMoney, toCents, toursOf, travelModes, yearTotal,
  type Cost, type Expense, type Leg, type TravelMode, type TravelSettings, type Trip,
} from './expenses'
import { localToday } from './expiry'
import { showDate, type Flight } from './model'
import { loadAirports } from './night'
import { syncSoon } from './sync'

async function store(e: Expense) {
  await saveExpense(e)
  syncSoon()
}

function Money({ label, value, onChange }: { label: string; value: number; onChange: (cents: number) => void }) {
  const [text, setText] = useState(inputMoney(value))
  return (
    <label className="field"><span>{label}</span>
      <input inputMode="decimal" value={text} placeholder="0.00" onChange={e => {
        const cents = toCents(e.target.value)
        e.target.setCustomValidity(cents === null ? 'Please enter an amount such as 59.93.' : '')
        setText(e.target.value)
        if (cents !== null) onChange(cents)
      }} />
    </label>
  )
}

function Km({ label, value, required, onChange }: { label: string; value?: number; required?: boolean; onChange: (km?: number) => void }) {
  return (
    <label className="field"><span>{label}</span>
      <input type="number" min="0" step="1" inputMode="numeric" required={required} value={value ?? ''}
        onChange={e => onChange(e.target.value ? Math.max(0, Math.trunc(Number(e.target.value))) : undefined)} />
    </label>
  )
}

function Mode({ label, value, none, onChange }: { label: string; value: TravelMode; none?: boolean; onChange: (m: TravelMode) => void }) {
  return (
    <label className="field"><span>{label}</span>
      <select value={value} onChange={e => onChange(e.target.value as TravelMode)}>
        {travelModes.filter(([key]) => none || key !== 'none').map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </select>
    </label>
  )
}

function Buttons({ entry, isNew, onClose }: { entry: Expense; isNew: boolean; onClose: () => void }) {
  async function remove() {
    if (!confirm('Delete this entry?')) return
    await store({ ...entry, deleted: true })
    onClose()
  }
  return (
    <>
      <button className="primary wide">Save</button>
      <button type="button" className="wide" onClick={onClose}>Cancel</button>
      {!isNew && <button type="button" className="danger wide" onClick={remove}>Delete</button>}
    </>
  )
}

function TripForm({ trip, isNew, onClose }: { trip: Trip; isNew: boolean; onClose: () => void }) {
  const [t, setT] = useState(trip)
  const [error, setError] = useState('')
  const leg = (key: 'there' | 'back', change: Partial<Leg>) => setT(old => ({ ...old, [key]: { ...old[key], ...change } }))
  const needsKm = [t.there, t.back].some(l => l.mode === 'car' || (l.mode === 'public' && t.purpose === 'base'))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!t.from || !t.to || t.to < t.from) return setError('The last day cannot be before the first day.')
    await store({ ...t, title: t.title.trim(), note: t.note.trim() })
    onClose()
  }
  return (
    <form className="card" onSubmit={submit}>
      <h2>{isNew ? 'New trip' : 'Edit trip'}</h2>
      <div className="grid">
        <DateInput label="First day" value={t.from} onChange={from => setT(old => ({ ...old, from, to: old.to < from ? from : old.to }))} />
        <DateInput label="Last day" value={t.to} onChange={to => setT(old => ({ ...old, to }))} />
        <label className="field"><span>Trip</span>
          <input required value={t.title} placeholder="FRA-JFK-FRA, standby, simulator" onChange={e => setT({ ...t, title: e.target.value })} />
        </label>
        <label className="field"><span>Purpose</span>
          <select value={t.purpose} onChange={e => setT({ ...t, purpose: e.target.value as Trip['purpose'] })}>
            {purposes.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
          </select>
        </label>
        <Mode label="Way there" none value={t.there.mode} onChange={mode => leg('there', { mode })} />
        {(t.there.mode === 'flight' || t.there.mode === 'public') && <Money label="Ticket there (€)" value={t.there.cost} onChange={cost => leg('there', { cost })} />}
        <Mode label="Way back" none value={t.back.mode} onChange={mode => leg('back', { mode })} />
        {(t.back.mode === 'flight' || t.back.mode === 'public') && <Money label="Ticket back (€)" value={t.back.cost} onChange={cost => leg('back', { cost })} />}
        {needsKm && <Km label={t.purpose === 'base' ? 'Home to home base (km), if different' : 'One way (km)'} value={t.km}
          required={t.purpose !== 'base'} onChange={km => setT(old => ({ ...old, km }))} />}
        <Money label="Hotel (€)" value={t.hotel} onChange={hotel => setT(old => ({ ...old, hotel }))} />
        <Money label="Other travel costs (€)" value={t.other} onChange={other => setT(old => ({ ...old, other }))} />
        <label className="field"><span>Note</span><input value={t.note} onChange={e => setT({ ...t, note: e.target.value })} /></label>
      </div>
      <p className="hint">Enter only what you paid yourself and did not get back.</p>
      {error && <p className="errors" role="alert">{error}</p>}
      <Buttons entry={trip} isNew={isNew} onClose={onClose} />
    </form>
  )
}

function CostForm({ cost, isNew, onClose }: { cost: Cost; isNew: boolean; onClose: () => void }) {
  const [c, setC] = useState(cost)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!c.date) return
    await store({ ...c, note: c.note.trim() })
    onClose()
  }
  return (
    <form className="card" onSubmit={submit}>
      <h2>{isNew ? 'New cost' : 'Edit cost'}</h2>
      <div className="grid">
        <DateInput label="Paid on" value={c.date} onChange={date => setC(old => ({ ...old, date }))} />
        <label className="field"><span>Category</span>
          <select value={c.category} onChange={e => setC({ ...c, category: e.target.value as Cost['category'] })}>
            {categories.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
          </select>
        </label>
        <Money label="Amount (€)" value={c.amount} onChange={amount => setC(old => ({ ...old, amount }))} />
        <label className="field"><span>Note</span><input value={c.note} onChange={e => setC({ ...c, note: e.target.value })} /></label>
      </div>
      <Buttons entry={cost} isNew={isNew} onClose={onClose} />
    </form>
  )
}

function Usual({ settings }: { settings: TravelSettings }) {
  const change = (next: Partial<TravelSettings>) => void store({ ...settings, ...next })
  return (
    <section className="card">
      <h2>Usual way to work</h2>
      <div className="grid">
        <Mode label="I usually travel by" value={settings.mode} onChange={mode => change({ mode })} />
        <Km label="Home to home base, one way (km)" value={settings.km} onChange={km => change({ km })} />
        {settings.mode === 'flight' && <Km label="Home to departure airport, one way (km)" value={settings.airportKm} onChange={airportKm => change({ airportKm })} />}
      </div>
      <p className="hint">
        Own car: €0.38 per kilometre of the shortest road, one way per trip. Train or public transport: the same, up to €4,500 a year, or your tickets if they cost more.
        Flight: the tickets you paid, plus the way to the airport. New trips start with this setting.
      </p>
    </section>
  )
}

const period = (a: string, b: string) => a === b ? showDate(a) : `${showDate(a)} – ${showDate(b)}`
const nameOf = <T extends string>(list: readonly (readonly [T, string])[], key: T) => list.find(([k]) => k === key)![1]
const paid = (t: Trip) => [t.there, t.back].reduce((sum, l) => sum + (l.mode === 'flight' || l.mode === 'public' ? l.cost : 0), t.hotel + t.other)

export function ExpensesView({ flights, homeBase }: { flights: Flight[]; homeBase: string }) {
  const all = useLiveQuery(async () => (await db.expenses.toArray()).filter(e => !e.deleted))
  const [year, setYear] = useState(Number(localToday().slice(0, 4)))
  const [editing, setEditing] = useState<Trip | Cost | null>(null)
  const [iata, setIata] = useState<Record<string, string>>({})
  useEffect(() => {
    loadAirports().then(a => setIata(Object.fromEntries(Object.entries(a.iata).map(([short, icao]) => [icao, short]))), () => {})
  }, [])
  if (!all) return null

  const settings = all.find(e => e.kind === 'settings') ?? noSettings
  const entries = all.filter(e => e.kind !== 'settings').sort((a, b) => start(b).localeCompare(start(a)))
  const shown = entries.filter(e => [start(e), e.kind === 'trip' ? e.to : e.date].some(d => d.startsWith(`${year}-`)))
  const missing = openTours(toursOf(flights, homeBase, icao => iata[icao] ?? icao), all).filter(t => t.from.startsWith(`${year}-`))
  const current = Number(localToday().slice(0, 4))
  const years = [...new Set([current, year, ...entries.map(e => Number(start(e).slice(0, 4))), current - 1])].filter(y => y >= 2023).sort((a, b) => b - a)
  const sum = yearTotal(all, settings, year)
  const isNew = editing !== null && !all.some(e => e.id === editing.id)
  const close = () => setEditing(null)
  const add = (entry: Trip | Cost) => { setEditing(entry); window.scrollTo(0, 0) }
  const today = localToday()
  const newDate = today.startsWith(`${year}-`) ? today : `${year}-12-31`
  const form = editing && (editing.kind === 'trip'
    ? <TripForm key={editing.id} trip={editing} isNew={isNew} onClose={close} />
    : <CostForm key={editing.id} cost={editing} isNew={isNew} onClose={close} />)

  return (
    <>
      <header>
        <h1>Work expenses</h1>
        <select aria-label="Year" value={year} onChange={e => { setYear(Number(e.target.value)); close() }}>
          {years.map(y => <option key={y}>{y}</option>)}
        </select>
      </header>
      {isNew && <section>{form}</section>}
      <dl className="tiles">
        <div><dt>Travel</dt><dd>{showMoney(sum.travel)}</dd></div>
        <div><dt>Hotels</dt><dd>{showMoney(sum.hotel)}</dd></div>
        <div><dt>Other costs</dt><dd>{showMoney(sum.costs)}</dd></div>
        {sum.applications > 0 && <div><dt>Job applications</dt><dd>{showMoney(sum.applications)}</dd></div>}
        <div><dt>Total</dt><dd>{showMoney(sum.total)}</dd></div>
        <div><dt>Lowers taxable income by</dt><dd>{showMoney(sum.above)}</dd></div>
      </dl>
      <p className="hint">
        Every employee in Germany already gets {showMoney(ALLOWANCE)} a year. Only what is above it counts in addition. This is an overview for your tax return, not tax advice.
        {sum.applications > 0 && ' Applications for a job abroad may not be deductible.'}
      </p>
      {sum.missingKm > 0 && <p className="hint bad">Trips by car or train without a distance: {sum.missingKm}. Enter the distance below, otherwise they count too little.</p>}
      <Usual settings={settings} />
      <div className="grid">
        <button className="primary" onClick={() => add(emptyTrip(settings, newDate))}>Add trip</button>
        <button onClick={() => add(emptyCost(newDate))}>Add cost</button>
      </div>
      {missing.length > 0 && (
        <section>
          <h2>From your logbook, no costs yet</h2>
          <ul className="list">
            {missing.map(t => (
              <li key={t.from + t.title}>
                <button onClick={() => add({ ...emptyTrip(settings, t.from), to: t.to, title: t.title, purpose: t.purpose })}>
                  <span className="grow"><strong>{t.title}</strong><small>{period(t.from, t.to)}</small></span><span>Add</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {shown.length > 0 && <section>
        <h2>Entries</h2>
        <ul className="list">
          {shown.map(e => (
            <li key={e.id}>
              {editing?.id === e.id ? form : (
                <button onClick={() => setEditing(e)}>
                  {e.kind === 'trip'
                    ? <><span className="grow"><strong>{e.title}</strong><small>{period(e.from, e.to)} · {nameOf(purposes, e.purpose)}</small></span><span className="time">{showMoney(paid(e))}</span></>
                    : <><span className="grow"><strong>{nameOf(categories, e.category)}</strong><small>{[showDate(e.date), e.note].filter(Boolean).join(' · ')}</small></span><span className="time">{showMoney(e.amount)}</span></>}
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>}
    </>
  )
}

const start = (e: Trip | Cost) => e.kind === 'trip' ? e.from : e.date
