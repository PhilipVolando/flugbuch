import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { DateInput } from './DateInput'
import { db, saveExpense } from './db'
import { allowancesOf, type Allowances } from './allowances'
import { buildTrips, changeTicket, gapsOf, toursOf, usualTrip, type Gap, type Item, type Need, type Standby } from './autoExpenses'
import {
  ACCOUNT_FLAT, ALLOWANCE, EQUIPMENT_FLAT, ROOM_CAP, accessOf, categories, covers, drying, emptyCost, emptyPass, emptyRoom, emptyTrip, hasRoom, isTicket, laundryCost, legCost, mealsFor,
  phoneShare, priceIn, purposes, settingsAt, showMoney, ticketPrice, washing, wayModes, yearTotal,
  type Cost, type Expense, type Laundry, type Leg, type PaidMeals, type Pass, type Room, type TravelMode, type TravelSettings, type Trip, type Way, type WayMode,
} from './expenses'
import { localToday } from './expiry'
import { mealRate, type Rate } from './mealRates'
import { showDate, type Flight } from './model'
import { loadAirports, type Airports } from './night'
import { Money, Segments, nameOf, period, store } from './expenseFields'
import { GapSheet } from './GapSheet'
import { ReceiptsView } from './ReceiptsView'
import { syncSoon } from './sync'
import { Icon } from './ui'

function Km({ label, value, required, onChange }: { label: string; value?: number; required?: boolean; onChange: (km?: number) => void }) {
  return (
    <label className="field"><span>{label}</span>
      <input type="number" min="0" step="1" inputMode="numeric" required={required} value={value ?? ''}
        onChange={e => onChange(e.target.value ? Math.max(0, Math.trunc(Number(e.target.value))) : undefined)} />
    </label>
  )
}

const modes: [TravelMode, string][] = [['flight', 'Flight'], ['public', 'Train, bus'], ['car', 'Car'], ['shared', 'Taxi'], ['none', 'None']]
type RateOf = (place: string, date: string) => Rate | undefined
function Place({ label, value, onChange }: { label: string; value?: string; onChange: (v?: string) => void }) {
  return (
    <label className="field"><span>{label}</span>
      <input value={value ?? ''} placeholder="Germany" maxLength={4} autoCapitalize="characters" autoCorrect="off" spellCheck={false} onChange={e => onChange(e.target.value.trim().toUpperCase() || undefined)} />
    </label>
  )
}
const ways: [WayMode, string][] = [['public', 'Public transport'], ['car', 'Car'], ['shared', 'Taxi, sharing']]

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
    <section className="card">
      <h2>{back ? 'Way back' : 'Way there'}</h2>
      <Segments label="By" value={leg.mode} options={modes} onChange={mode => onChange({ mode })} />
      <div className="grid">
      {paid(leg.mode) && <Money label={leg.mode === 'shared' ? 'Bill (€)' : 'Ticket (€)'} value={leg.cost} known={leg.known} onChange={(cost, known) => onChange({ cost, known })} />}
      {leg.mode === 'flight' && <>
        <WaySelect label={back ? 'Airport to home by' : 'Home to airport by'} value={access.mode} onChange={mode => setAccess({ mode })} />
        {paid(access.mode) && <Money label="Single ticket or bill (€)" value={access.cost} onChange={cost => setAccess({ cost })} />}
        <WaySelect label={back ? 'Work to airport by' : 'Airport to work by'} none value={onward?.mode}
          onChange={mode => onChange({ onward: mode && { cost: 0, ...onward, mode } })} />
        {onward && (base || onward.mode === 'car') && <Km label={back ? 'Work to airport (km)' : 'Airport to work (km)'} required value={onward.km} onChange={km => onChange({ onward: { ...onward, km } })} />}
        {onward && paid(onward.mode) && <Money label="Single ticket or bill (€)" value={onward.cost} onChange={cost => onChange({ onward: { ...onward, cost } })} />}
      </>}
      </div>
    </section>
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

function TripForm({ trip, settings, isNew, item, rateOf, onClose }: { rateOf: RateOf; trip: Trip; settings: TravelSettings; isNew: boolean; item?: Item; onClose: () => void }) {
  const [t, setT] = useState(trip)
  const [mealsKey, setMealsKey] = useState(0)
  const [error, setError] = useState('')
  const auto = !!item?.auto
  const rate = rateOf(t.mealsAt ?? '', t.from)
  const leg = (key: 'there' | 'back', change: Partial<Leg>) => setT(old => ({ ...old, [key]: { ...old[key], ...change } }))
  const legs = [...(item?.arrived ? [] : [t.there]), ...(t.stayed ? [] : [t.back])]
  const needsKm = legs.some(l => l.mode === 'car' || ((l.mode === 'public' || l.mode === 'shared') && t.purpose === 'base'))
  const shared = t.purpose === 'base' && legs.some(l => l.mode === 'shared' || (l.mode === 'flight' && (accessOf(l, settings).mode === 'shared' || l.onward?.mode === 'shared')))

  async function save(change: Partial<Trip> = {}) {
    const { state: _, ...rest } = t
    await store({ ...rest, title: t.title.trim(), note: t.note.trim(), ...(auto && (t.from !== trip.from || t.to !== trip.to) && { ownDates: true }), ...change })
    onClose()
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!t.from || !t.to || t.to < t.from) return setError('The last day cannot be before the first day.')
    await save()
  }
  return (
    <form onSubmit={submit}>
      <header><h1>{isNew ? 'New trip' : t.title}</h1></header>
      <section className="card">
        <div className="grid">
          <DateInput label="First day" value={t.from} onChange={from => setT(old => ({ ...old, from, to: old.to < from ? from : old.to }))} />
          <DateInput label="Last day" value={t.to} onChange={to => setT(old => ({ ...old, to }))} />
          {!auto && <label className="field"><span>Trip</span>
            <input required value={t.title} placeholder="FRA-JFK-FRA, standby, simulator" onChange={e => setT({ ...t, title: e.target.value })} />
          </label>}
          <label className="field"><span>Purpose</span>
            <select value={t.purpose} onChange={e => setT({ ...t, purpose: e.target.value as Trip['purpose'] })}>
              {purposes.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
            </select>
          </label>
        </div>
      </section>
      {item?.arrived ? <p className="hint">You stayed after the trip before, so there is no way there.</p>
        : <LegFields key={`there-${t.purpose}`} leg={t.there} base={t.purpose === 'base'} settings={settings} onChange={change => leg('there', change)} />}
      {settings.commute !== false && <section className="card">
        <Segments label="After this trip" value={t.stayed ? 'stayed' : 'home'} options={[['home', 'Went home'], ['stayed', 'Stayed there']]}
          onChange={v => setT(old => ({ ...old, stayed: v === 'stayed' }))} />
      </section>}
      {!t.stayed && <LegFields key={`back-${t.purpose}`} back leg={t.back} base={t.purpose === 'base'} settings={settings} onChange={change => leg('back', change)} />}
      <section className="card">
        <div className="grid">
          {needsKm && <Km label={t.purpose === 'base' ? 'Home to home base (km), if different' : 'One way (km)'} value={t.km}
            required={t.purpose !== 'base'} onChange={km => setT(old => ({ ...old, km }))} />}
          <Money label="Hotel (€)" value={t.hotel} onChange={(hotel, known) => setT(old => ({ ...old, hotel, ...(known && { askHotel: false }) }))} />
          <Money label="Other travel costs (€)" value={t.other} onChange={other => setT(old => ({ ...old, other }))} />
          {t.purpose !== 'base' && <Money key={mealsKey} label="Meal allowance (€)" value={t.meals ?? 0} known={t.meals !== undefined}
            onChange={(meals, known) => setT(old => ({ ...old, meals: known ? meals : undefined }))} />}
          {t.purpose !== 'base' && <Place label="Meals abroad: airport or city" value={t.mealsAt} onChange={mealsAt => setT(old => ({ ...old, mealsAt }))} />}
          <label className="field"><span>Note</span><input value={t.note} onChange={e => setT({ ...t, note: e.target.value })} /></label>
        </div>
        {t.purpose !== 'base' && t.from && t.to >= t.from && <>
          {rate && <button type="button" className="wide" onClick={() => { setT(old => ({ ...old, meals: mealsFor(old, rate) })); setMealsKey(k => k + 1) }}>
            Use meal allowance for {t.mealsAt || 'Germany'}: {showMoney(mealsFor(t, rate))}
          </button>}
          {rate ? <p className="hint">
            Only if your employer paid no allowance for these days{t.from === t.to && ' and you were away for more than 8 hours'}. Take off {showMoney(rate.full / 5)} for each breakfast you were given.
          </p> : <p className="hint bad">No official rate found for {t.mealsAt} in {t.from.slice(0, 4)}. Check the code or enter the amount yourself.</p>}
        </>}
        {shared && <p className="hint">On the way to your home base a taxi or shared car counts with the distance, not with the bill.</p>}
        <p className="hint">Enter only what you paid yourself and did not get back.</p>
      </section>
      {error && <p className="errors" role="alert">{error}</p>}
      {auto ? <>
        <button className="primary wide">{t.state === 'skip' ? 'Save and count' : 'Save'}</button>
        <button type="button" className="wide" onClick={onClose}>Cancel</button>
        {item.changed && trip.id.startsWith('tour-') && <button type="button" className="wide" onClick={() => save({ state: 'auto' })}>Back to automatic</button>}
        {t.state !== 'skip' && <button type="button" className="danger wide" onClick={() => save({ state: 'skip' })}>Do not count this trip</button>}
      </> : <Buttons entry={trip} isNew={isNew} onClose={onClose} />}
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
    if (p.to && p.to < p.from) return setError('The last month cannot be before the first month.')
    if (p.refund > p.price) return setError('The employer cannot pay more than the price.')
    await store({ ...p, title: p.title.trim() })
    onClose()
  }
  const first = Number(pass.from.slice(0, 4))
  const years = Math.max(Number((pass.to ?? pass.from).slice(0, 4)) - first, 0) + 1
  const months = Array.from({ length: 12 * years }, (_, i) => `${first + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`)
  const month = (label: string, key: 'from' | 'to') => (
    <label className="field"><span>{label}</span>
      <select value={p[key] ?? ''} onChange={e => setP({ ...p, [key]: e.target.value || undefined })}>
        {key === 'to' && <option value="">Still running</option>}
        {months.map(m => <option key={m} value={m}>{showMonth(m)}</option>)}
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

function RoomForm({ room, isNew, onClose }: { room: Room; isNew: boolean; onClose: () => void }) {
  const [r, setR] = useState(room)
  const [error, setError] = useState('')
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (r.household === undefined) return setError('Please answer the question about your own household.')
    if (r.to && r.to < r.from) return setError('The last month cannot be before the first month.')
    await store(r)
    onClose()
  }
  const first = Math.min(Number(r.from.slice(0, 4)), Number(localToday().slice(0, 4)) - 3)
  const last = Math.max(Number((r.to ?? r.from).slice(0, 4)), Number(localToday().slice(0, 4)) + 1)
  const months = Array.from({ length: 12 * (last - first + 1) }, (_, i) => `${first + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`)
  const month = (label: string, key: 'from' | 'to') => (
    <label className="field"><span>{label}</span>
      <select value={r[key] ?? ''} onChange={e => setR({ ...r, [key]: e.target.value || undefined })}>
        {key === 'to' && <option value="">Still running</option>}
        {months.map(m => <option key={m} value={m}>{showMonth(m)}</option>)}
      </select>
    </label>
  )
  return (
    <form className="card" onSubmit={submit}>
      <h2>{isNew ? 'New second home' : 'Edit second home'}</h2>
      <p className="hint">A flat or a fixed room near your home base. Single hotel nights belong in the trip.</p>
      <div className="grid">
        {month('First month', 'from')}
        {month('Last month', 'to')}
        <Money label="Rent and utilities per month (€)" value={r.rent} onChange={rent => setR(old => ({ ...old, rent }))} />
        <Money label="Parking space per month (€)" value={r.parking} onChange={parking => setR(old => ({ ...old, parking }))} />
      </div>
      <Segments label="Do you have your own household where you live, and pay your share of its costs?" value={r.household === undefined ? undefined : r.household ? 'yes' : 'no'}
        options={[['yes', 'Yes'], ['no', 'No']]} onChange={v => { setError(''); setR({ ...r, household: v === 'yes' }) }} />
      {r.household === false && <p className="hint bad">Without your own household the second home does not count. Your trips count as before.</p>}
      {r.household && <p className="hint">Rent and utilities count up to {showMoney(ROOM_CAP)} a month, parking on top. Only one trip home per week counts. Enter furniture under “Add cost”. If the rent changes, end this entry and add a new one.</p>}
      {error && <p className="errors" role="alert">{error}</p>}
      <Buttons entry={room} isNew={isNew} onClose={onClose} />
    </form>
  )
}

function MealsForm({ entry, isNew, dueWith, ownCosts, onClose }: { entry: PaidMeals; isNew: boolean; dueWith: (breakfast: boolean) => Allowances; ownCosts: boolean; onClose: () => void }) {
  const [m, setM] = useState(entry)
  const { due, days, missing } = dueWith(m.breakfast)
  async function submit(e: FormEvent) {
    e.preventDefault()
    await store(m)
    onClose()
  }
  return (
    <form className="card" onSubmit={submit}>
      <h2>Meal allowances {m.year}</h2>
      <p className="hint">From your flights and the official rates you are entitled to this for {days} days:</p>
      <dl className="totals">
        <div><dt>You are entitled to</dt><dd>{showMoney(due)}</dd></div>
        <div><dt>Counts for your tax</dt><dd>{showMoney(Math.max(0, due - m.paid))}</dd></div>
      </dl>
      <div className="grid"><Money label="Paid tax-free by your employer (€)" value={m.paid} onChange={paid => setM(old => ({ ...old, paid }))} /></div>
      <p className="hint">Usually in line 20 of your wage tax certificate (Lohnsteuerbescheinigung), otherwise in your monthly allowance statements. Leave out the taxed part. During the year enter what was paid so far.</p>
      <Segments label="Did your employer pay for breakfast at the hotel?" value={m.breakfast ? 'yes' : 'no'} options={[['no', 'No'], ['yes', 'Yes']]} onChange={v => setM({ ...m, breakfast: v === 'yes' })} />
      <p className="hint">Paid breakfast takes off 20 % of the full rate for each morning. Free crew meals on board can lower the amount further, ask your tax adviser. Positioning counts once you have entered it.</p>
      {missing > 0 && <p className="hint bad">No official rate found for {missing} {missing === 1 ? 'day' : 'days'}. They are not included.</p>}
      {ownCosts && <p className="hint bad">You also entered a “Meal allowance difference” under other costs. Delete it, otherwise it counts twice.</p>}
      <Buttons entry={entry} isNew={isNew} onClose={onClose} />
    </form>
  )
}

/** Warum mal die Tickets und mal die Kilometer zählen. */
const ticketRule = <>
  <p>The tax office compares two amounts for the whole year: everything you paid for trains and public transport, including your Deutschlandticket, and the distance allowance of €0.38 per km for all your ways to the home base. That includes days by car, taxi or car sharing. The higher amount counts, never both. Flight tickets always count on top.</p>
  <p>As long as your tickets are higher, your km are ignored. They stay saved. If the km are worth more at the end of the year, for example on long train rides, the app uses them instead.</p>
</>

function HowItCounts() {
  return (
    <details className="card">
      <summary><strong>How it counts</strong><Icon name="next" /></summary>
      <h3>Tickets or km</h3>
      {ticketRule}
      <h3>Way to your home base</h3>
      <p>€0.38 per km of the shortest road, one way per trip. Ways without your own car count up to €4,500 a year, unless your tickets cost more. Taxi and car sharing: only the distance. Flight: the tickets you paid in full, plus the way to and from the airports.</p>
      <h3>Training or duty elsewhere</h3>
      <p>What you really paid counts, or €0.30 per driven km with your own car. A meal allowance is possible if you were away for more than 8 hours and your employer paid none.</p>
      <h3>Second home near your home base</h3>
      <p>Rent and utilities count up to {showMoney(ROOM_CAP)} a month, parking and necessary furniture on top. Single items above €800 net are usually spread over several years. One trip home per week counts: the flight ticket you paid, or the tickets or km as above, without the €4,500 limit. The app picks the trip with the highest ticket and ignores the others. You need your own household where you live and a work reason for the second home. The tax office may reject a room taken only for comfort.</p>
      <h3>Meal allowances on your trips</h3>
      <p>Only the part your employer did not pay tax-free counts. The app works out each day from your flights: the lower rate on the first and last day, the full rate in between, for the place you reached before midnight. A day trip needs more than 8 hours from first off-block to last on-block. Simulator days are asked separately.</p>
      <h3>Going home</h3>
      <p>After every trip the app assumes that you went home. If you stayed, open the trip and choose “Stayed there”.</p>
      <h3>The first {showMoney(ALLOWANCE)}</h3>
      <p>Every employee in Germany gets this amount without receipts. Only what is above it lowers your taxable income further. Trade union fees count in addition from 2026. This is an overview for your tax return, not tax advice.</p>
    </details>
  )
}

function Setup({ all, homeBase, onClose }: { all: Expense[]; homeBase: string; onClose: () => void }) {
  const versions = all.filter(e => e.kind === 'settings')
  const tickets = all.filter(isTicket)
  const today = localToday()
  const current = settingsAt(versions, today)
  const isFirst = current.commute === undefined
  const [s, setS] = useState<TravelSettings>({ ...current, commute: current.commute ?? (current.mode === 'flight' ? true : undefined), from: isFirst ? `${today.slice(0, 4)}-01-01` : current.from })
  const owned = tickets.find(p => covers(p, today.slice(0, 7)))
  const [ticket, setTicket] = useState(owned ? { price: priceIn(owned, Number(today.slice(0, 4))), refund: owned.refund } : null)
  const [room, setRoom] = useState<Room | null>(null)
  const rooms = all.filter(e => e.kind === 'room').sort((a, b) => b.from.localeCompare(a.from))
  const [error, setError] = useState('')
  const set = (next: Partial<TravelSettings>) => setS(old => ({ ...old, ...next }))
  const from = s.from ?? ''

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (s.commute === undefined) return setError('Please choose whether you commute.')
    if (!from) return setError('Please choose the day from which this is valid.')
    if (ticket && ticket.refund > ticket.price) return setError('The employer cannot pay more than the price.')
    // Ein späterer Beginn ist ein neuer Abschnitt, der alte gilt für die Touren davor weiter.
    const same = versions.find(v => v.from === from) ?? (!isFirst && from < (current.from ?? '') ? current : undefined)
    await saveExpense({ ...s, id: same?.id ?? `settings-${from}`, home: s.home?.trim(), airport: s.airport?.trim().toUpperCase() })
    // Der übliche Preis gilt je Jahr, deshalb zählt der aus dem Jahr des Beginns.
    const year = Number(from.slice(0, 4))
    const usual = ticket && [year, Number(today.slice(0, 4))].some(y => ticketPrice(y) === ticket.price)
    for (const p of changeTicket(tickets, from.slice(0, 7), ticket && { ...ticket, price: usual ? ticketPrice(year) : ticket.price }, () => emptyPass(Number(from.slice(0, 4))))) await saveExpense(p)
    syncSoon()
    onClose()
  }
  const byFlight = s.commute && s.mode === 'flight'
  const airport = s.airport?.trim().toUpperCase() || 'the airport'
  if (room) return <RoomForm room={room} isNew={!rooms.some(r => r.id === room.id)} onClose={() => { setRoom(null); window.scrollTo(0, 0) }} />
  return (
    <form onSubmit={submit}>
      <header><h1>My way to work</h1></header>
      <section className="card">
        <Segments label="Do you commute to your home base?" value={s.commute === undefined ? undefined : s.commute ? 'yes' : 'no'} options={[['yes', 'I commute'], ['no', 'I live nearby']]}
          onChange={v => set({ commute: v === 'yes', ...(v === 'no' && s.mode === 'flight' && { mode: 'car' }) })} />
        {s.commute !== undefined && <>
          <div className="grid">
            {s.commute && <label className="field"><span>I live in</span><input value={s.home ?? ''} onChange={e => set({ home: e.target.value })} /></label>}
            <div className="field"><span>Home base</span><strong className="fixed">{homeBase || 'Set it under Defaults'}</strong></div>
            {!byFlight && <Km label="Home to home base, one way (km)" required value={s.km} onChange={km => set({ km })} />}
          </div>
          <Segments label="I usually travel by" value={s.mode} options={s.commute ? [['flight', 'Flight'], ['public', 'Train'], ['car', 'Car']] : [['car', 'Car'], ['public', 'Public transport']]} onChange={mode => set({ mode })} />
          {byFlight && <><div className="grid"><Km label="Home to home base by road (km)" value={s.km} onChange={km => set({ km })} /></div>
            <p className="hint">Only needed for days on which you go by train or car instead.</p></>}
        </>}
      </section>
      {byFlight && <section className="card">
        <h2>Home to {airport}</h2>
        <div className="grid">
          <label className="field"><span>Airport</span><input value={s.airport ?? ''} placeholder="BER" autoCapitalize="characters" onChange={e => set({ airport: e.target.value })} /></label>
          <Km label="One way (km)" required value={s.airportKm} onChange={airportKm => set({ airportKm })} />
        </div>
        <Segments label="By" value={s.airportMode ?? 'public'} options={ways} onChange={airportMode => set({ airportMode })} />
        <div className="grid">
          <WaySelect label={`Onward from ${homeBase || 'arrival'} by`} none value={s.onward?.mode} onChange={mode => set({ onward: mode && { cost: 0, ...s.onward, mode } })} />
          {s.onward && <Km label="Onward, one way (km)" required value={s.onward.km} onChange={km => set({ onward: { ...s.onward!, km } })} />}
        </div>
      </section>}
      {s.commute !== undefined && <>
        <section className="card">
          <Segments label="Do you have a Deutschlandticket?" value={ticket ? 'yes' : 'no'} options={[['yes', 'Yes'], ['no', 'No']]}
            onChange={v => setTicket(v === 'yes' ? ticket ?? { price: ticketPrice(Number(from.slice(0, 4))), refund: 0 } : null)} />
          {ticket && <>
            <div className="grid">
              <Money label="Per month (€)" value={ticket.price} onChange={price => setTicket({ ...ticket, price })} />
              <Money label="Paid by employer (€)" value={ticket.refund} onChange={refund => setTicket({ ...ticket, refund })} />
            </div>
            {s.mode === 'car' || (byFlight && s.airportMode && s.airportMode !== 'public')
              ? <p className="hint">By car or taxi your km count. The ticket counts instead if you also use public transport on the way to work and your tickets cost more than all km of the year.</p>
              : <div className="hint"><p><strong>Your ticket replaces your km, they are not added.</strong></p>{ticketRule}</div>}
          </>}
        </section>
        <section className="card">
          <Segments label="Where is your simulator training?" value={s.simElsewhere ? 'else' : 'base'} options={[['base', 'At my home base'], ['else', 'Elsewhere']]} onChange={v => set({ simElsewhere: v === 'else' })} />
          {s.simElsewhere && s.mode === 'car' && <div className="grid"><Km label="Home to simulator, one way (km)" required value={s.simKm} onChange={simKm => set({ simKm })} /></div>}
          {s.simElsewhere && <div className="grid"><Place label="Abroad? Airport or city" value={s.simAt} onChange={simAt => set({ simAt })} /></div>}
          <p className="hint">{s.simElsewhere ? 'After each training the app asks whether a meal allowance applies.' : 'Training at your home base counts like a normal duty, without a meal allowance.'}</p>
        </section>
        {s.commute && <section className="card">
          <h2>Second home near {homeBase || 'your home base'}</h2>
          {rooms.length > 0 && <ul className="list">{rooms.map(r => (
            <li key={r.id}><button type="button" onClick={() => setRoom(r)}>
              <span className="grow"><strong>{r.to ? `${showMonth(r.from)} – ${showMonth(r.to)}` : `since ${showMonth(r.from)}`}</strong>{!r.household && <small>does not count</small>}</span>
              <span className="time">{showMoney(r.rent + r.parking)} / month</span>
            </button></li>
          ))}</ul>}
          <button type="button" className="wide" onClick={() => setRoom(emptyRoom(`${today.slice(0, 4)}-01`))}>Add second home</button>
          <p className="hint">Only if you rent a flat or a fixed room there.</p>
        </section>}
        <section className="card">
          <h2>Valid from</h2>
          <DateInput label="Valid from" value={from} onChange={from => set({ from })} />
          <p className="hint">{isFirst ? 'From this day trips are entered automatically. Trips you entered yourself stay as they are.' : 'Did something change? Choose the day it changed. Earlier trips keep the old setting.'}</p>
        </section>
      </>}
      {error && <p className="errors" role="alert">{error}</p>}
      <button className="primary wide">Save</button>
      <button type="button" className="wide" onClick={onClose}>Cancel</button>
    </form>
  )
}

const needText: Record<Need, string> = { there: 'ticket missing', back: 'ticket missing', hotel: 'hotel missing', km: 'distance missing', meals: 'meal allowance?' }

/** Eine Fahrt, zu der noch etwas fehlt, mit Feldern nur für das Fehlende. */
function NeedCard({ item, rateOf, onOpen }: { item: Item; rateOf: RateOf; onOpen: () => void }) {
  const { raw, trip, needs } = item
  const [v, setV] = useState<{ there?: number; back?: number; hotel?: number; km?: number }>({})
  const fields = needs.filter(n => n !== 'meals')
  const rate = rateOf(trip.mealsAt ?? '', trip.from)
  async function submit(e: FormEvent) {
    e.preventDefault()
    await store({
      ...raw,
      ...(v.there !== undefined && { there: { ...raw.there, cost: v.there, known: true } }),
      ...(v.back !== undefined && { back: { ...raw.back, cost: v.back, known: true } }),
      ...(v.hotel !== undefined && { hotel: v.hotel, askHotel: false }),
      ...(v.km !== undefined && { km: v.km }),
    })
    setV({})
  }
  const money = (key: 'there' | 'back' | 'hotel', label: string) => needs.includes(key) &&
    <Money label={label} value={0} onChange={(cents, known) => setV(old => ({ ...old, [key]: known ? cents : undefined }))} />
  return (
    <li className="card">
      <button type="button" className="plain" onClick={onOpen}>
        <span className="grow"><strong>{raw.title}</strong><small>{period(raw.from, raw.to)} · {[...new Set(needs.map(n => needText[n]))].join(', ')}</small></span><Icon name="next" />
      </button>
      {fields.length > 0 && <form onSubmit={submit} className="quick">
        {money('there', 'There (€)')}{money('back', 'Back (€)')}{money('hotel', 'Hotel (€)')}
        {needs.includes('km') && <Km label="One way (km)" value={v.km} onChange={km => setV(old => ({ ...old, km }))} />}
        <button className="primary" disabled={Object.values(v).every(x => x === undefined)}>Save</button>
      </form>}
      {needs.includes('meals') && <>
        <p className="hint">{raw.from === raw.to ? 'Were you away for more than 8 hours, and did your employer pay no meal allowance?' : 'Did you stay overnight, and did your employer pay no meal allowance?'}</p>
        <div className="answers">
          {rate ? <button type="button" onClick={() => store({ ...raw, meals: mealsFor(trip, rate) })}>Yes, count {showMoney(mealsFor(trip, rate))}</button>
            : <button type="button" onClick={onOpen}>Yes, enter amount</button>}
          <button type="button" onClick={() => store({ ...raw, meals: 0 })}>No</button>
        </div>
      </>}
    </li>
  )
}

/** Seltenere Einträge, von Hand. */
function AddSheet({ options, onClose }: { options: [string, () => void][]; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="add-title" onClose={onClose} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div>
        <h2 id="add-title" tabIndex={-1} autoFocus>Add by hand</h2>
        {options.map(([label, run]) => <button key={label} className="wide" onClick={() => { onClose(); run() }}>{label}</button>)}
        <button className="wide" onClick={onClose}>Cancel</button>
      </div>
    </dialog>
  )
}

function StandbyCard({ standby, settings, homeBase, room }: { room: boolean; standby: Standby; settings: TravelSettings; homeBase: string }) {
  const trip = usualTrip({ ...standby, title: `Standby ${homeBase}`.trim(), purpose: 'base' }, settings)
  return (
    <li className="card">
      <strong>{trip.title}</strong><small>{period(standby.from, standby.to)} · did you travel there?</small>
      <div className="answers">
        {!room && <button type="button" onClick={() => store({ ...trip, askHotel: true })}>Yes, with hotel</button>}
        <button type="button" onClick={() => store(trip)}>{room ? 'Yes' : 'Yes, no hotel'}</button>
        <button type="button" onClick={() => store({ ...trip, state: 'skip' })}>No</button>
      </div>
    </li>
  )
}

const showMonth = (m: string) => new Date(`${m}-01T00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const paid = (t: Trip) => legCost(t.there, t.purpose) + legCost(t.back, t.purpose) + t.hotel + t.other + (t.meals ?? 0)

const how: Record<TravelMode, string> = { flight: 'flight', public: 'train, bus', car: 'car', shared: 'taxi', none: '' }
const details = (t: Trip) => [...new Set([how[t.there.mode], how[t.back.mode], t.hotel > 0 && 'hotel', !!t.meals && 'meal allowance'])].filter(Boolean).join(', ')
const byCar = (t: Trip) => [t.there, t.back].some(l => l.mode === 'car' || l.mode === 'public' || l.mode === 'shared')

export function ExpensesView({ flights, homeBase, onPosition, onBack }: { flights: Flight[]; homeBase: string; onPosition: (f: Flight) => void; onBack: () => void }) {
  const all = useLiveQuery(async () => (await db.expenses.toArray()).filter(e => !e.deleted))
  const today = localToday()
  const [year, setYear] = useState(Number(today.slice(0, 4)))
  const [page, setPage] = useState<Entry | PaidMeals | File[] | 'setup' | null>(null)
  const [iata, setIata] = useState<Record<string, string>>({})
  const [airports, setAirports] = useState<Airports>()
  const [adding, setAdding] = useState(false)
  const [gap, setGap] = useState<Gap | null>(null)
  const rateOf: RateOf = (place, date) => mealRate(place, date, airports?.iata ?? {})
  useEffect(() => {
    loadAirports().then(a => { setAirports(a); setIata(Object.fromEntries(Object.entries(a.iata).map(([short, icao]) => [icao, short]))) }, () => {})
  }, [])
  const code = (icao: string) => iata[icao] ?? icao
  const built = useMemo(() => all && buildTrips(all, flights, homeBase, icao => iata[icao] ?? icao, today), [all, flights, homeBase, iata, today])
  // Nicht gezählte Touren und solche mit eigenem Betrag bleiben beim Vergleich der Spesen außen vor.
  const flown = useMemo(() => {
    const own = new Set(all?.filter(e => e.kind === 'trip' && (e.state === 'skip' || e.meals)).map(e => e.id))
    return toursOf(flights, homeBase, icao => icao, today).filter(t => t.done && t.to <= today && !own.has(t.id))
  }, [all, flights, homeBase, today])
  if (!all || !built) return null

  const go = (next: typeof page) => { setPage(next); window.scrollTo(0, 0) }
  const close = () => go(null)
  const settings = all.filter(e => e.kind === 'settings')
  const back = (label: string, onClick: () => void) => <button type="button" className="back" onClick={onClick}><Icon name="back" />{label}</button>

  const paidMeals = all.filter(e => e.kind === 'meals').find(e => e.year === year)
  const dueWith = (breakfast: boolean): Allowances => airports ? allowancesOf(flown, year, airports, breakfast) : { due: 0, days: 0, missing: 0 }

  if (Array.isArray(page)) {
    const now = settingsAt(settings, today)
    return <>
      {back('Work expenses', close)}
      <ReceiptsView files={page} items={built.items} costs={all.filter(e => e.kind === 'cost')} today={today}
        places={{ home: [now.home, now.airport].filter(n => n !== undefined), base: homeBase ? [code(homeBase)] : [] }} onClose={close} />
    </>
  }
  if (page) {
    const item = page !== 'setup' ? built.items.find(i => i.raw.id === page.id) : undefined
    const isNew = page !== 'setup' && !item && !all.some(e => e.id === page.id)
    return <>
      {back('Work expenses', close)}
      {page === 'setup' ? <Setup all={all} homeBase={homeBase && code(homeBase)} onClose={close} />
        : page.kind === 'trip' ? <TripForm trip={page} settings={settingsAt(settings, page.from)} rateOf={rateOf} isNew={isNew} item={item} onClose={close} />
        : page.kind === 'meals' ? <MealsForm entry={page} isNew={isNew} dueWith={dueWith} ownCosts={all.some(e => e.kind === 'cost' && e.category === 'meals' && e.date.startsWith(`${year}-`))} onClose={close} />
        : page.kind === 'pass' ? <PassForm pass={page} isNew={isNew} onClose={close} />
        : <CostForm cost={page} isNew={isNew} onClose={close} />}
    </>
  }

  const ready = settings.some(s => s.commute !== undefined)
  const thisYear = (e: { from: string; to?: string }) => e.from <= `${year}-12-31` && (e.to ?? '9999') >= `${year}-01`
  const items = built.items.filter(i => thisYear(i.raw))
  const open = items.filter(i => i.needs.length > 0)
  const done = items.filter(i => !i.needs.length && !i.raw.state)
  const months = [...done.reduce((map, i) => map.set(i.raw.from.slice(0, 7), [...(map.get(i.raw.from.slice(0, 7)) ?? []), i]), new Map<string, Item[]>())]
  const skipped = items.filter(i => i.raw.state === 'skip')
  const standby = built.standby.filter(thisYear)
  const gaps = gapsOf(flights, homeBase).filter(g => g.days.some(d => d.startsWith(`${year}-`)) && !all.some(e => e.id === g.id))
  const others = all.filter(e => e.kind === 'cost' || e.kind === 'pass').filter(e => e.kind === 'pass' ? thisYear(e) : e.date.startsWith(`${year}-`))
    .sort((a, b) => start(b).localeCompare(start(a)))
  const current = Number(today.slice(0, 4))
  const years = [...new Set([current, year, current - 1, ...[...all.filter(e => e.kind === 'cost' || e.kind === 'pass'), ...built.items.map(i => i.raw)].map(e => Number(start(e).slice(0, 4)))])]
    .filter(y => y >= 2023).sort((a, b) => b - a)
  const meals = dueWith(!!paidMeals?.breakfast)
  const sum = yearTotal([...built.items.map(i => i.trip), ...all.filter(e => e.kind !== 'trip')], settings, year, today.slice(0, 7), meals.due)
  const newDate = today.startsWith(`${year}-`) ? today : `${year}-12-31`
  const row = (i: Item) => (
    <li key={i.raw.id}>
      <button onClick={() => go(i.raw)}>
        <span className="grow"><strong>{i.raw.title}</strong><small>{[period(i.raw.from, i.raw.to), details(i.trip), i.extra > 0 && (i.extra === 2 ? 'both ways not counted, one trip home a week' : 'one way not counted, one trip home a week')].filter(Boolean).join(' · ')}</small></span>
        <span className="time">{paid(i.trip) || !byCar(i.trip) ? showMoney(paid(i.trip)) : 'by km'}</span>
      </button>
    </li>
  )

  return (
    <>
      {back('More', onBack)}
      <header>
        <h1>Work expenses</h1>
        <select className="narrow" aria-label="Year" value={year} onChange={e => setYear(Number(e.target.value))}>
          {years.map(y => <option key={y}>{y}</option>)}
        </select>
      </header>
      {!ready && <section className="card">
        <h2>Let the app do the work</h2>
        <p className="hint">Tell it once how you get to work. After that every trip and training from your logbook is entered by itself.</p>
        <button className="primary wide" onClick={() => go('setup')}>Set up my way to work</button>
      </section>}
      <details className="card total">
        <summary><span><small>{year === current ? 'Costs so far' : 'Costs'}</small><strong>{showMoney(sum.total)}</strong><small>Lowers your taxable income by {showMoney(sum.above)}</small></span><Icon name="next" /></summary>
        <dl className="totals">
          <div><dt>Travel</dt><dd>{showMoney(sum.travel)}</dd></div>
          <div><dt>Hotels</dt><dd>{showMoney(sum.hotel)}</dd></div>
          {sum.room > 0 && <div><dt>Second home</dt><dd>{showMoney(sum.room)}</dd></div>}
          {sum.meals > 0 && <div><dt>Meal allowances</dt><dd>{showMoney(sum.meals)}</dd></div>}
          <div><dt>Other costs</dt><dd>{showMoney(sum.costs)}</dd></div>
          {sum.applications > 0 && <div><dt>Job applications</dt><dd>{showMoney(sum.applications)}</dd></div>}
        </dl>
        {sum.tickets > 0 && <p className="hint">
          Way to your home base: {sum.tickets > sum.distance ? `your train and public transport tickets (${showMoney(sum.tickets)}) count and all km (${showMoney(sum.distance)}) are ignored, because the tickets are higher`
            : `your km (${showMoney(sum.distance)}) count instead of your train and public transport tickets (${showMoney(sum.tickets)}), because they are not lower`}.
        </p>}
        {sum.applications > 0 && <p className="hint">Applications for a job abroad may not be deductible.</p>}
      </details>
      <div className="grid adds">
        <label className="button primary">Add receipt
          <input type="file" multiple accept="image/*,application/pdf,.pdf" onChange={e => { if (e.target.files?.length) go([...e.target.files]) }} />
        </label>
        <button onClick={() => setAdding(true)}>Add by hand</button>
      </div>
      {adding && <AddSheet onClose={() => setAdding(false)} options={[
        ['Cost', () => go(emptyCost(newDate))], ['Trip', () => go(emptyTrip(settingsAt(settings, newDate), newDate))], ['Travel pass', () => go(emptyPass(year))],
      ]} />}
      {gap && <GapSheet gap={gap} title={`${code(gap.leg.dep)} → ${code(gap.leg.arr)}`} onPosition={onPosition} onClose={() => setGap(null)} />}
      {sum.missingKm > 0 && <p className="hint bad">Ways by car or train without a distance: {sum.missingKm}. Enter it under “My way to work” or in the trip, otherwise they count too little.</p>}
      {open.length + standby.length + gaps.length > 0 && <section>
        <h2>Needs you ({open.length + standby.length + gaps.length})</h2>
        <ul className="needs">
          {gaps.map(g => <li key={g.id} className="card">
            <button type="button" className="plain" onClick={() => setGap(g)}>
              <span className="grow"><strong>{code(g.leg.dep)} → {code(g.leg.arr)}</strong><small>How did you get there?</small></span><Icon name="next" />
            </button>
          </li>)}
          {open.map(i => <NeedCard key={i.raw.id + i.needs.join()} item={i} rateOf={rateOf} onOpen={() => go(i.raw)} />)}
          {standby.map(s => <StandbyCard key={s.id} standby={s} settings={settingsAt(settings, s.from)} homeBase={homeBase && code(homeBase)} room={hasRoom(all.filter(e => e.kind === 'room'), s.from.slice(0, 7))} />)}
        </ul>
      </section>}
      {(meals.due > 0 || paidMeals) && <section><h2>Meal allowances</h2><ul className="list"><li>
        <button onClick={() => go(paidMeals ?? { id: `meals-${year}`, updatedAt: '', kind: 'meals', year, paid: 0, breakfast: false })}>
          <span className="grow"><strong>{paidMeals ? 'Compared with your employer' : 'Compare with your employer'}</strong><small>{meals.days} days, {showMoney(meals.due)} by official rates{!paidMeals && ', not counted yet'}</small></span>
          {paidMeals ? <span className="time">{showMoney(sum.meals)}</span> : <Icon name="next" />}
        </button>
      </li></ul></section>}
      {done.length > 0 && <section>
        <h2>Trips</h2>
        {months.map(([month, list]) => (
          <details key={month} className="card trips">
            <summary><strong>{showMonth(month)}</strong><small>{list.length} {list.length === 1 ? 'trip' : 'trips'}</small><span className="time">{list.some(i => paid(i.trip)) ? showMoney(list.reduce((n, i) => n + paid(i.trip), 0)) : 'by km'}</span><Icon name="next" /></summary>
            <ul className="list">{list.map(row)}</ul>
          </details>
        ))}
      </section>}
      {others.length > 0 && <section>
        <h2>Other costs</h2>
        <ul className="list">
          {others.map(e => (
            <li key={e.id}>
              <button onClick={() => go(e)}>
                {e.kind === 'pass'
                  ? <><span className="grow"><strong>{e.title}</strong><small>{e.to ? `${showMonth(e.from)} – ${showMonth(e.to)}` : `since ${showMonth(e.from)}`}</small></span><span className="time">{showMoney(priceIn(e, year) - e.refund)} / month</span></>
                  : <><span className="grow"><strong>{nameOf(categories, e.category)}</strong><small>{[showDate(e.date), e.note].filter(Boolean).join(' · ')}</small></span><span className="time">{showMoney(e.amount)}</span></>}
              </button>
            </li>
          ))}
        </ul>
      </section>}
      {skipped.length > 0 && <details className="card"><summary><strong>Not counted ({skipped.length})</strong><Icon name="next" /></summary><ul className="list">{skipped.map(row)}</ul></details>}
      {ready && <button className="wide setup" onClick={() => go('setup')}>My way to work</button>}
      <HowItCounts />
    </>
  )
}

type Entry = Trip | Cost | Pass
const start = (e: Entry) => e.kind === 'cost' ? e.date : e.from
