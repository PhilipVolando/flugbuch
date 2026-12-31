import { useEffect, useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { DateInput } from './DateInput'
import { db, saveExpense } from './db'
import {
  ACCOUNT_FLAT, ALLOWANCE, EQUIPMENT_FLAT, accessOf, categories, drying, laundryCost, phoneShare, washing, emptyCost, emptyPass, emptyTrip, germanMeals, inputMoney, legCost, noSettings, openTours, purposes, showMoney, toCents, toursOf, travelModes,
  wayModes, yearTotal, type Cost, type Expense, type Laundry, type Leg, type Pass, type TravelMode, type TravelSettings, type Trip, type Way, type WayMode,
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

function WaySelect({ label, value, none, onChange }: { label: string; value?: WayMode; none?: boolean; onChange: (m?: WayMode) => void }) {
  return (
    <label className="field"><span>{label}</span>
      <select value={value ?? ''} onChange={e => onChange((e.target.value || undefined) as WayMode | undefined)}>
        {none && <option value="">None, 0 km</option>}
        {wayModes.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </select>
    </label>
  )
}

/** Weg zur oder von der Arbeit. Beim Flug kommen der Weg zum Flughafen und die Weiterfahrt dazu. */
function LegFields({ leg, back, base, settings, onChange }: { leg: Leg; back?: boolean; base: boolean; settings: TravelSettings; onChange: (change: Partial<Leg>) => void }) {
  const access = accessOf(leg, settings)
  const paid = (mode: TravelMode) => mode === 'flight' || mode === 'public' || (mode === 'shared' && !base)
  const { onward } = leg
  const setAccess = (change: Partial<Way>) => onChange({ access: { mode: access.mode, cost: access.cost, ...change } })
  return (
    <>
      <Mode label={back ? 'Way back' : 'Way there'} none value={leg.mode} onChange={mode => onChange({ mode })} />
      {paid(leg.mode) && <Money label={leg.mode === 'shared' ? 'Cost (€)' : back ? 'Ticket back (€)' : 'Ticket there (€)'} value={leg.cost} onChange={cost => onChange({ cost })} />}
      {leg.mode === 'flight' && <>
        <WaySelect label={back ? 'Airport to home by' : 'Home to airport by'} value={access.mode} onChange={mode => setAccess({ mode })} />
        {paid(access.mode) && <Money label="Single ticket or bill (€)" value={access.cost} onChange={cost => setAccess({ cost })} />}
        <WaySelect label={back ? 'Work to airport by' : 'Airport to work by'} none value={onward?.mode}
          onChange={mode => onChange({ onward: mode && { cost: 0, ...onward, mode } })} />
        {onward && (base || onward.mode === 'car') && <Km label={back ? 'Work to airport (km)' : 'Airport to work (km)'} required value={onward.km} onChange={km => onChange({ onward: { ...onward, km } })} />}
        {onward && paid(onward.mode) && <Money label="Single ticket or bill (€)" value={onward.cost} onChange={cost => onChange({ onward: { ...onward, cost } })} />}
      </>}
    </>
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

function TripForm({ trip, settings, isNew, onClose }: { trip: Trip; settings: TravelSettings; isNew: boolean; onClose: () => void }) {
  const [t, setT] = useState(trip)
  const [mealsKey, setMealsKey] = useState(0)
  const [error, setError] = useState('')
  const leg = (key: 'there' | 'back', change: Partial<Leg>) => setT(old => ({ ...old, [key]: { ...old[key], ...change } }))
  const needsKm = [t.there, t.back].some(l => l.mode === 'car' || ((l.mode === 'public' || l.mode === 'shared') && t.purpose === 'base'))
  const shared = t.purpose === 'base' && [t.there, t.back].some(l => l.mode === 'shared' || (l.mode === 'flight' && (accessOf(l, settings).mode === 'shared' || l.onward?.mode === 'shared')))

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
        <LegFields key={`there-${t.purpose}`} leg={t.there} base={t.purpose === 'base'} settings={settings} onChange={change => leg('there', change)} />
        <LegFields key={`back-${t.purpose}`} back leg={t.back} base={t.purpose === 'base'} settings={settings} onChange={change => leg('back', change)} />
        {needsKm && <Km label={t.purpose === 'base' ? 'Home to home base (km), if different' : 'One way (km)'} value={t.km}
          required={t.purpose !== 'base'} onChange={km => setT(old => ({ ...old, km }))} />}
        <Money label="Hotel (€)" value={t.hotel} onChange={hotel => setT(old => ({ ...old, hotel }))} />
        <Money label="Other travel costs (€)" value={t.other} onChange={other => setT(old => ({ ...old, other }))} />
        {t.purpose !== 'base' && <Money key={mealsKey} label="Meal allowance (€)" value={t.meals ?? 0} onChange={meals => setT(old => ({ ...old, meals }))} />}
        <label className="field"><span>Note</span><input value={t.note} onChange={e => setT({ ...t, note: e.target.value })} /></label>
      </div>
      {t.purpose !== 'base' && t.from && t.to >= t.from && <>
        <button type="button" className="wide" onClick={() => { setT(old => ({ ...old, meals: germanMeals(old.from, old.to) })); setMealsKey(k => k + 1) }}>
          Use German meal allowance: {showMoney(germanMeals(t.from, t.to))}
        </button>
        <p className="hint">
          Only if your employer paid no allowance for these days{t.from === t.to && ' and you were away for more than 8 hours'}. Take off €5.60 for each breakfast you were given. Other countries have other rates.
        </p>
      </>}
      {shared && <p className="hint">On the way to your home base a taxi or shared car counts with the distance, not with the bill.</p>}
      <p className="hint">Enter only what you paid yourself and did not get back.</p>
      {error && <p className="errors" role="alert">{error}</p>}
      <Buttons entry={trip} isNew={isNew} onClose={onClose} />
    </form>
  )
}

/** Übliche Pauschalen und Schätzungen für die gewählte Kostenart. */
function Flat({ category, onUse }: { category: Cost['category']; onUse: (amount: number, note: string) => void }) {
  const [l, setL] = useState<Laundry>({ kg: 0, people: 1, wash: 'warm', dry: 'none', iron: false })
  const [phone, setPhone] = useState({ bill: 0, months: 12 })
  const use = (amount: number, note: string) => <button type="button" className="wide" disabled={!amount} onClick={() => onUse(amount, note)}>Use {showMoney(amount)}</button>
  if (category === 'account') return <>
    {use(ACCOUNT_FLAT, 'Usual flat amount')}
    <p className="hint">Tax offices usually accept {showMoney(ACCOUNT_FLAT)} a year for your salary account without receipts.</p>
  </>
  if (category === 'equipment') return <>
    {use(EQUIPMENT_FLAT, 'Flat amount without receipts')}
    <p className="hint">Some tax offices accept {showMoney(EQUIPMENT_FLAT)} a year without receipts, many no longer do. Do not add it to items you enter one by one.</p>
  </>
  if (category === 'phone') return <>
    <div className="grid">
      <Money label="Your monthly bill (€)" value={phone.bill} onChange={bill => setPhone(old => ({ ...old, bill }))} />
      <Km label="Months" value={phone.months} onChange={(months = 0) => setPhone(old => ({ ...old, months: Math.min(months, 12) }))} />
    </div>
    {use(phoneShare(phone.bill, phone.months), `20 % of the bill, ${phone.months} months`)}
    <p className="hint">Without itemised proof 20 % of the bill counts, up to €20 a month, if you use your phone for work regularly.</p>
  </>
  if (category !== 'uniform') return null
  return <>
    <h3>Washed at home</h3>
    <div className="grid">
      <Km label="Uniform washed per year (kg)" value={l.kg || undefined} onChange={(kg = 0) => setL(old => ({ ...old, kg }))} />
      <label className="field"><span>People in your household</span>
        <select value={l.people} onChange={e => setL({ ...l, people: Number(e.target.value) })}>
          {[1, 2, 3, 4].map(n => <option key={n} value={n}>{n === 4 ? '4 or more' : n}</option>)}
        </select>
      </label>
      <label className="field"><span>Programme</span>
        <select value={l.wash} onChange={e => setL({ ...l, wash: e.target.value as Laundry['wash'] })}>
          {Object.entries(washing).map(([key, [text]]) => <option key={key} value={key}>{text}</option>)}
        </select>
      </label>
      <label className="field"><span>Dryer</span>
        <select value={l.dry} onChange={e => setL({ ...l, dry: e.target.value as Laundry['dry'] })}>
          {Object.entries(drying).map(([key, [text]]) => <option key={key} value={key}>{text}</option>)}
        </select>
      </label>
      <label className="field"><span>Ironed</span>
        <select value={l.iron ? 'yes' : 'no'} onChange={e => setL({ ...l, iron: e.target.value === 'yes' })}><option value="no">No</option><option value="yes">Yes</option></select>
      </label>
    </div>
    {use(laundryCost(l), `Washed at home: ${l.kg} kg, ${washing[l.wash][0]}, ${l.people === 4 ? '4 or more' : l.people} in household`)}
    <p className="hint">There is no official flat amount. This is an estimate with the consumer association rates of 2002, which your tax office may question. Note how often you wash. For dry cleaning enter the bills.</p>
  </>
}

function CostForm({ cost, isNew, onClose }: { cost: Cost; isNew: boolean; onClose: () => void }) {
  const [c, setC] = useState(cost)
  const [amountKey, setAmountKey] = useState(0)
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
        <Money key={amountKey} label="Amount (€)" value={c.amount} onChange={amount => setC(old => ({ ...old, amount }))} />
        <label className="field"><span>Note</span><input value={c.note} onChange={e => setC({ ...c, note: e.target.value })} /></label>
      </div>
      <Flat key={c.category} category={c.category} onUse={(amount, note) => { setC(old => ({ ...old, amount, note })); setAmountKey(n => n + 1) }} />
      <Buttons entry={cost} isNew={isNew} onClose={onClose} />
    </form>
  )
}

function PassForm({ pass, isNew, onClose }: { pass: Pass; isNew: boolean; onClose: () => void }) {
  const [p, setP] = useState(pass)
  const [error, setError] = useState('')
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (p.to < p.from) return setError('The last month cannot be before the first month.')
    if (p.refund > p.price) return setError('The employer cannot pay more than the price.')
    await store({ ...p, title: p.title.trim() })
    onClose()
  }
  const month = (label: string, key: 'from' | 'to') => (
    <label className="field"><span>{label}</span>
      <select value={p[key]} onChange={e => setP({ ...p, [key]: e.target.value })}>
        {Array.from({ length: 12 }, (_, i) => `${pass.from.slice(0, 4)}-${String(i + 1).padStart(2, '0')}`).map(m =>
          <option key={m} value={m}>{showMonth(m)}</option>)}
      </select>
    </label>
  )
  return (
    <form className="card" onSubmit={submit}>
      <h2>{isNew ? 'New travel pass' : 'Edit travel pass'}</h2>
      <div className="grid">
        <label className="field"><span>Name</span><input required value={p.title} onChange={e => setP({ ...p, title: e.target.value })} /></label>
        <Money label="Price per month (€)" value={p.price} onChange={price => setP(old => ({ ...old, price }))} />
        {month('First month', 'from')}
        {month('Last month', 'to')}
        <Money label="Paid by employer per month (€)" value={p.refund} onChange={refund => setP(old => ({ ...old, refund }))} />
      </div>
      <p className="hint">Enter only months in which you also used it on the way to work.</p>
      {error && <p className="errors" role="alert">{error}</p>}
      <Buttons entry={pass} isNew={isNew} onClose={onClose} />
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
        {settings.mode === 'flight' && <WaySelect label="Home to departure airport by" value={settings.airportMode ?? 'public'} onChange={airportMode => change({ airportMode })} />}
      </div>
      <p className="hint">
        Own car: €0.38 per kilometre of the shortest road, one way per trip. Train or public transport: the same, up to €4,500 a year, or your tickets if they cost more.
        Taxi or car sharing: only the distance. Flight: the tickets you paid, plus the way to and from the airports. New trips start with this setting.
      </p>
    </section>
  )
}

const showMonth = (m: string) => new Date(`${m}-01T00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const period = (a: string, b: string) => a === b ? showDate(a) : `${showDate(a)} – ${showDate(b)}`
const nameOf = <T extends string>(list: readonly (readonly [T, string])[], key: T) => list.find(([k]) => k === key)![1]
const paid = (t: Trip) => legCost(t.there, t.purpose) + legCost(t.back, t.purpose) + t.hotel + t.other + (t.meals ?? 0)

export function ExpensesView({ flights, homeBase }: { flights: Flight[]; homeBase: string }) {
  const all = useLiveQuery(async () => (await db.expenses.toArray()).filter(e => !e.deleted))
  const [year, setYear] = useState(Number(localToday().slice(0, 4)))
  const [editing, setEditing] = useState<Entry | null>(null)
  const [iata, setIata] = useState<Record<string, string>>({})
  useEffect(() => {
    loadAirports().then(a => setIata(Object.fromEntries(Object.entries(a.iata).map(([short, icao]) => [icao, short]))), () => {})
  }, [])
  if (!all) return null

  const settings = all.find(e => e.kind === 'settings') ?? noSettings
  const entries = all.filter(e => e.kind !== 'settings').sort((a, b) => start(b).localeCompare(start(a)))
  const shown = entries.filter(e => [start(e), end(e)].some(d => d.startsWith(`${year}-`)))
  const missing = openTours(toursOf(flights, homeBase, icao => iata[icao] ?? icao), all).filter(t => t.from.startsWith(`${year}-`))
  const current = Number(localToday().slice(0, 4))
  const years = [...new Set([current, year, ...entries.map(e => Number(start(e).slice(0, 4))), current - 1])].filter(y => y >= 2023).sort((a, b) => b - a)
  const sum = yearTotal(all, settings, year)
  const isNew = editing !== null && !all.some(e => e.id === editing.id)
  const close = () => setEditing(null)
  const add = (entry: Entry) => { setEditing(entry); window.scrollTo(0, 0) }
  const today = localToday()
  const newDate = today.startsWith(`${year}-`) ? today : `${year}-12-31`
  const form = editing && (editing.kind === 'trip'
    ? <TripForm key={editing.id} trip={editing} settings={settings} isNew={isNew} onClose={close} />
    : editing.kind === 'pass' ? <PassForm key={editing.id} pass={editing} isNew={isNew} onClose={close} />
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
      {sum.publicTickets > 0 && <p className="hint">
        Train and public transport: {sum.publicTickets > sum.publicDistance ? `your tickets (${showMoney(sum.publicTickets)}) count, because they are higher than the distance (${showMoney(sum.publicDistance)})`
          : `the distance (${showMoney(sum.publicDistance)}) counts, because it is not lower than your tickets (${showMoney(sum.publicTickets)})`}.
      </p>}
      <Usual settings={settings} />
      <div className="grid">
        <button className="primary" onClick={() => add(emptyTrip(settings, newDate))}>Add trip</button>
        <button onClick={() => add(emptyCost(newDate))}>Add cost</button>
        <button onClick={() => add(emptyPass(year))}>Add travel pass</button>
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
                    : e.kind === 'pass'
                    ? <><span className="grow"><strong>{e.title}</strong><small>{showMonth(e.from)} – {showMonth(e.to)} · travel pass</small></span><span className="time">{showMoney(e.price - e.refund)} / month</span></>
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

type Entry = Trip | Cost | Pass
const start = (e: Entry) => e.kind === 'cost' ? e.date : e.from
const end = (e: Entry) => e.kind === 'cost' ? e.date : e.to
