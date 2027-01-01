import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, deleteFlight, deleteSignature, deleteTrack, saveExpiry, saveSignature, saveAircraft, saveFlight } from './db'
import { lookupAircraft } from './lookup'
import { syncSoon } from './sync'
import { ActualTimes } from './TimesFromFlightAware'
import { belongs } from './track'
import { TrackMap } from './TrackMap'
import { SignatureField, type NewSignature } from './SignatureField'
import { CheckUpdates } from './CheckUpdates'
import { checkKinds, proposeUpdates, type Check, type Update } from './checks'
import { DateInput } from './DateInput'
import { TimeInput } from './TimeInput'
import { Segments } from './ui'
import { loadAirports, nightMinutes, nightMovements, toIcao, type Airports } from './night'
import {
  aircraftKey, blockTime, categories, categoryOf, cleanRegistration, dutyTypes, emptyFlight, endOf, formatMinutes, isPositioning, launchMethods, looksLikeFstd, operationOf, operations, otherCrew, picusTime, roles, secondPilot, showDate, toMinutes,
  validate, withSecondPilot,
  type Aircraft, type Category, type Defaults, type DutyType, type Expiry, type Flight, type Launch, type Operation, type Optional, type Role,
} from './model'

const durations = [
  ...roles, ['night', 'Night'], ['ifr', 'IFR'],
] as const
type Duration = (typeof durations)[number][0]

const movementKeys = ['takeoffsDay', 'takeoffsNight', 'landingsDay', 'landingsNight'] as const
type Movements = Partial<Pick<Flight, (typeof movementKeys)[number]>>
const movementsOf = (f: Flight): Movements => Object.fromEntries(movementKeys.map(key => [key, f[key]]))

/** Dauern, die nur die FAA verlangt. Sie werden nie berechnet. */
const faaTimes = [['solo', 'Solo'], ['instrumentActual', 'Actual instr.'], ['instrumentSimulated', 'Simulated instr.']] as const
type FaaTime = (typeof faaTimes)[number][0]

const Field = ({ label, children }: { label: string; children: ReactNode }) =>
  <label className="field"><span>{label}</span>{children}</label>

function Stepper({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button type="button" aria-label={`${label}: one less`} disabled={value <= 0} onClick={() => onChange(value - 1)}>−</button>
      <input type="number" min="0" inputMode="numeric" aria-label={label} value={value}
        onChange={e => onChange(Math.max(0, Math.trunc(Number(e.target.value))))} />
      <button type="button" aria-label={`${label}: one more`} onClick={() => onChange(value + 1)}>+</button>
    </div>
  )
}

export function FlightForm({ flight, template, duty, aircraft, flights, legs, defaults, expiries, onClose, onSaved }: {
  flight: Flight | null
  template?: Flight // Vorlage für einen neuen Flug, zum Beispiel den Rückflug
  duty: boolean // neuer Eintrag ist ein Dienst, kein Flug
  aircraft: Aircraft[]
  flights: Flight[]
  legs: Flight[] // Flüge als Crew und Positionierungen, ohne diesen Eintrag
  defaults: Defaults
  expiries: Expiry[]
  onClose: () => void
  onSaved: (message: string) => void
}) {
  const source = flight ?? template
  const [f, setF] = useState<Flight>(() => source ?? {
    ...emptyFlight(), dep: defaults.homeBase ?? '',
    ...(duty && { kind: 'duty' as const, flightNumber: '' }),
  })
  const known = aircraft.find(a => a.id === source?.aircraftId)
  const [registration, setRegistration] = useState(known?.registration ?? source?.draft?.registration ?? '')
  const [plane, setPlane] = useState({
    manufacturer: known?.manufacturer ?? '', type: known?.type ?? '',
    icaoType: known?.icaoType ?? source?.draft?.type ?? '',
  })
  const [lookupText, setLookupText] = useState('')
  const lastLookup = useRef(aircraftKey(known?.registration ?? ''))
  // Von Hand geänderte und gespeicherte Dauern. Alle übrigen werden berechnet.
  const [manual, setManual] = useState<Partial<Record<Duration, string>>>(() => flight?.kind === 'flight' && !flight.draft
    ? Object.fromEntries(durations.map(([key]) => {
        const value = key === 'copilot' ? flight.copilot - picusTime(flight) : flight[key]
        return [key, value ? formatMinutes(value) : '']
      }))
    : {})
  const [picus, setPicus] = useState(() => flight && picusTime(flight) ? formatMinutes(picusTime(flight)) : '')
  const [faa, setFaa] = useState(() => Object.fromEntries(faaTimes.map(([key]) =>
    [key, flight?.[key] ? formatMinutes(flight[key]) : ''])) as Record<FaaTime, string>)
  const [pf, setPf] = useState(flight?.pf)
  // Von Hand gezählte Starts und Landungen. Ältere Einträge ohne PF/PM behalten ihre Werte.
  const [counted, setCounted] = useState<Movements | undefined>(() =>
    flight?.kind === 'fstd' || (flight?.kind === 'flight' && !flight.draft && (flight.pf === undefined || flight.movementsManual)) ? movementsOf(flight) : undefined)
  const [role, setRole] = useState<Role | ''>(() => source && !source.draft
    ? roles.find(([key]) => source[key] > 0)?.[0] ?? ''
    : defaults.role)
  const signature = useLiveQuery(async () => flight ? db.signatures.get(flight.id) : undefined, [flight?.id])
  const track = useLiveQuery(async () => flight ? db.tracks.get(flight.id) : undefined, [flight?.id])
  const [signed, setSigned] = useState<NewSignature>() // gesetzt, aber noch nicht mit dem Eintrag gespeichert
  const [airports, setAirports] = useState<Airports>()
  const [fstdTime, setFstdTime] = useState(flight?.kind === 'fstd' ? formatMinutes(flight.total) : '')
  const [split, setSplit] = useState(false) // Zeit auf mehrere Funktionen verteilen
  // Zweiter Pilot, solange von Hand geändert. Sonst aus der Crew oder der eigene Name.
  const [second, setSecond] = useState<string>()
  // Crew ohne den eigenen Namen, solange von Hand geändert.
  const [others, setOthers] = useState<string>()
  const [errors, setErrors] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const recognised = useRef(false) // Art des Eintrags stammt aus der Kennung
  // Von Hand geänderte Vorschläge für Ablaufdaten, je Nachweis.
  const [changed, setChanged] = useState<Record<string, Partial<Update>>>({})
  // Bereits gespeicherte Checks haben ihre Ablaufdaten schon geändert.
  const newChecks = f.kind === 'fstd' ? (f.checks ?? []).filter(c => !flight?.checks?.includes(c)) : []
  const updates = f.date ? newChecks.flatMap(c => proposeUpdates(c, f.date, plane.icaoType, expiries))
    .map((u): Update => ({ ...u, ...changed[u.expiry.id] })) : []

  // Zweite Strecke einer Positionierung mit Zwischenstopp. Sie wird ein eigener Eintrag, weil Ruhezeit und Spesensatz am Stopp zählen.
  const [onward, setOnward] = useState<Flight>()
  const setNext = (patch: Partial<Flight>) => setOnward(old => old && { ...old, ...patch })
  const next = onward && isPositioning(f) ? { ...onward, dep: f.arr } : undefined

  // Passt eine Positionierung nach Ort und Zeit zwischen die übrigen Strecken?
  const misfitOf = (f: Flight, legs: Flight[]) => {
    if (!isPositioning(f) || !f.date || !f.off || !f.on) return ''
    const start = `${f.date}T${f.off}`, end = endOf(f)
    const near = legs.filter(l => l.kind !== 'fstd' && l.off && l.on && l.dep && l.arr)
    const clash = near.find(l => `${l.date}T${l.off}` < end && endOf(l) > start)
    if (clash) return `This overlaps with ${clash.dep} – ${clash.arr}, ${showDate(clash.date)}, ${clash.off} – ${clash.on}.`
    const before = near.filter(l => endOf(l) <= start).sort((a, b) => endOf(a).localeCompare(endOf(b))).at(-1)
    return before && before.arr !== toIcao(f.dep, airports) ? `Before this time you last arrived at ${before.arr}, not at ${toIcao(f.dep, airports)}. Please check day and time.` : ''
  }

  const set = (patch: Partial<Flight>) => setF(old => ({ ...old, ...patch }))
  const block = blockTime(f.off, f.on) ?? 0

  useEffect(() => setErrors([]), [f.kind]) // die Meldungen galten der anderen Art von Eintrag
  useEffect(() => { loadAirports().then(setAirports, () => {}) }, [])
  useEffect(() => { if (!known && registration && f.kind !== 'duty') void registrationDone() }, [])

  const from = airports?.positions[toIcao(f.dep, airports)]
  const to = airports?.positions[toIcao(f.arr, airports)]
  const night = f.date && block && from && to ? nightMinutes(f.date, f.off, block, from, to) : null
  const dark = f.date && block && from && to ? nightMovements(f.date, f.off, block, from, to) : null
  const flown = pf && f.kind === 'flight' ? 1 : 0 // im Simulator nur von Hand
  const movements: Movements = counted ?? (!airports && flight && flight.pf === pf ? movementsOf(flight) : {
    takeoffsDay: dark?.takeoff ? 0 : flown, takeoffsNight: dark?.takeoff ? flown : 0,
    landingsDay: dark?.landing ? 0 : flown, landingsNight: dark?.landing ? flown : 0,
  })

  // Ausgeblendete Felder erscheinen trotzdem, wenn in diesem Eintrag etwas darin steht.
  const visible = (key: Optional, used = false) => used || !defaults.hidden?.includes(key)

  // Die Operation gehört zum Flugzeug. Nur wenn sie dort noch fehlt, fragt der Eintrag einmal danach.
  const [asked, setAsked] = useState<Operation | ''>('')
  const aircraftId = aircraftKey(registration)
  const stored = flight && !flight.draft && flight.kind === 'flight' && flight.aircraftId === aircraftId ? flight.operation
    : operationOf(aircraftId, plane.icaoType.trim().toUpperCase(), aircraft, flights) ?? (f.draft && f.operation === 'MP' ? 'MP' : undefined)
  // Ebenso die Kategorie, vorbelegt mit Flugzeug. Segelflugzeuge haben keine Operation.
  const storedCategory = categoryOf(aircraftId, plane.icaoType.trim().toUpperCase(), aircraft)
  const [askedCategory, setAskedCategory] = useState<Category>('aeroplane')
  const category = storedCategory ?? askedCategory
  const sailplane = f.kind === 'flight' && category === 'sailplane'
  const operation = sailplane ? 'SP_SE' : stored ?? asked

  // Die Nachtzeit wird immer berechnet. Nur ohne bekannte Flugplätze lässt sie sich eintragen.
  // Flugzeuge mit zwei Piloten (MP) fliegen in der Regel ganz nach IFR, änderbar.
  const own = Math.max(0, block - (role === 'copilot' ? toMinutes(picus) ?? 0 : 0))
  const text = Object.fromEntries(durations.map(([key]) => [key, key === 'night' && night !== null ? formatMinutes(night)
    : manual[key] ?? (key === role && own ? formatMinutes(own) : key === 'ifr' && operation === 'MP' && block ? formatMinutes(block) : '')])) as Record<Duration, string>

  const ownName = defaults.ownName ?? ''
  const hasSecond = f.kind === 'fstd' || role === 'copilot' || role === 'dual'
  const secondName = second ?? secondPilot(f, ownName)
  const shownCrew = others ?? otherCrew(f, ownName)

  function changeRole(next: Role | '') {
    const rest = { ...manual }
    for (const [key] of roles) delete rest[key]
    setManual(rest)
    setRole(next)
    if (next !== 'copilot') setPicus('')
  }

  /** Die übrige Zeit bleibt Co-pilot, außer die Zeit ist auf mehrere Funktionen verteilt. */
  function changePicus(value: string) {
    setPicus(value)
    if (!roles.some(([key]) => key !== 'copilot' && text[key])) setManual(({ copilot: _, ...rest }) => rest)
  }

  /** Simulatoren sind schon beim Tippen an der Kennung zu erkennen. */
  function changeRegistration(value: string) {
    setRegistration(value)
    const simulator = looksLikeFstd(value)
    if (simulator && f.kind === 'flight') {
      recognised.current = true
      set({ kind: 'fstd' })
      setLookupText('Recognised as a simulator. If that is wrong, change the entry type.')
    } else if (!simulator && recognised.current) {
      recognised.current = false
      set({ kind: 'flight' })
      setLookupText('')
    }
  }

  function toggleCheck(check: Check) {
    setF(({ checks = [], ...old }) =>
      ({ ...old, checks: checks.includes(check) ? checks.filter(c => c !== check) : [...checks, check] }))
  }

  async function registrationDone() {
    const key = aircraftKey(registration)
    if (!key || key === lastLookup.current) return
    lastLookup.current = key
    const saved = aircraft.find(a => a.id === key)
    if (saved) {
      setRegistration(saved.registration)
      setPlane(saved)
      set({ kind: saved.fstd || looksLikeFstd(saved.registration) ? 'fstd' : 'flight' })
      // Der Hinweis zum Simulator bleibt stehen: Verschwände er hier, rutschte der nächste Klick daneben.
      if (!recognised.current) setLookupText('')
      return
    }
    if (looksLikeFstd(registration)) {
      set({ kind: 'fstd' })
      setPlane({ manufacturer: '', type: '', icaoType: plane.icaoType })
      setLookupText('Recognised as a simulator. If that is wrong, change the entry type.')
      return
    }
    setPlane({ manufacturer: '', type: '', icaoType: source?.draft?.type ?? '' })
    setLookupText('Looking up type …')
    const result = await lookupAircraft(cleanRegistration(registration))
    if (lastLookup.current !== key) return
    if (result.status === 'found') {
      setPlane(result)
      setLookupText('Type taken from adsbdb.com. Please check.')
    } else {
      setLookupText(result.status === 'unknown'
        ? 'Registration not found. Please enter or check the type.'
        : 'Lookup not possible. Please enter or check the type.')
    }
  }

  // Eine übernommene Kennung wird wie eine eingetippte nachgeschlagen.
  const [aircraftFrom, setAircraftFrom] = useState('')
  useEffect(() => { if (aircraftFrom) void registrationDone() }, [aircraftFrom])

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (saving) return
    const found: string[] = []
    if (e.currentTarget.querySelector('[data-wrong]')) found.push('A time is not valid. Please enter it as hh:mm, for example 09:55.')
    // Der eigene Name ist im Feld ausgeblendet, bleibt aber gespeichert.
    const ownLines = (f.crew ?? '').split('\n').filter(line => line.trim() && !otherCrew({ ...f, crew: line }, ownName))
    const crew = others === undefined ? (f.crew ?? '').trim() : [others.trim(), ...ownLines].filter(Boolean).join('\n')
    const faaMinutes: Partial<Record<FaaTime, number>> = {}
    for (const [key, label] of faaTimes) {
      if (!faa[key].trim() || f.kind === 'duty' || (f.kind === 'fstd' && key !== 'instrumentSimulated')) continue
      const value = toMinutes(faa[key])
      if (value === null) found.push(`${label}: please enter as hours:minutes, for example 1:30.`)
      else if (value) faaMinutes[key] = value
    }
    let entry: Flight
    const positioning = (f: Flight): Flight => ({ ...emptyFlight(), id: f.id, kind: 'duty', dutyType: 'positioning', date: f.date, dep: toIcao(f.dep, airports), arr: toIcao(f.arr, airports), off: f.off, on: f.on, total: blockTime(f.off, f.on) ?? 0,
      flightNumber: f.flightNumber.trim().toUpperCase(), remarks: f.remarks, ...(f.report && { report: f.report }) })
    const second = next && positioning(next)
    if (isPositioning(f)) {
      entry = positioning(f)
    } else if (f.kind === 'duty') {
      entry = { ...emptyFlight(), id: f.id, kind: 'duty', date: f.date, off: f.off, on: f.on, total: block,
        dutyType: f.dutyType ?? 'ground', flightNumber: f.flightNumber, remarks: f.remarks }
    } else if (f.kind === 'fstd') {
      if (Boolean(f.off) !== Boolean(f.on)) found.push('Enter both start and end of duty, or neither.')
      entry = { ...emptyFlight(), id: f.id, kind: 'fstd', date: f.date, aircraftId, off: f.off, on: f.on,
        remarks: f.remarks, total: toMinutes(fstdTime) ?? 0, picName: f.picName.trim(), crew, ...movements, ...faaMinutes, ...(f.checks?.length && { checks: f.checks }) }
      // Mit Kürzel (CP, FO), damit beide beim nächsten Öffnen wieder im richtigen Feld stehen.
      entry.crew = withSecondPilot({ ...entry, operation: 'MP' }, secondName, ownName)
      if (updates.some(u => u.apply && !u.expires)) found.push('A new expiry date is missing.')
    } else {
      const minutes = {} as Record<Duration, number>
      for (const [key, label] of durations) {
        const value = text[key].trim() ? toMinutes(text[key]) : 0
        if (value === null) found.push(`${label}: please enter as hours:minutes, for example 1:30.`)
        minutes[key] = value ?? 0
      }
      const picusMinutes = picus.trim() ? toMinutes(picus) : 0
      if (picusMinutes === null) found.push('PICUS: please enter as hours:minutes, for example 1:30.')
      minutes.copilot += picusMinutes ?? 0
      if (!operation) found.push('Operation is missing. It is asked only once per aircraft.')
      if (sailplane && !f.launch) found.push('Launch method is missing.')
      entry = { ...f, solo: undefined, instrumentActual: undefined, instrumentSimulated: undefined, ...faaMinutes, launch: sailplane ? f.launch : undefined,
        ...minutes, ...movements, pf, movementsManual: counted !== undefined, picus: picusMinutes ?? 0, operation: operation || f.operation, total: block, aircraftId, nightManual: night === null && minutes.night > 0,
        dep: toIcao(f.dep, airports), arr: toIcao(f.arr, airports), picName: f.picName.trim(),
        flightNumber: f.flightNumber.trim().toUpperCase(), crew, draft: undefined }
      if (hasSecond) entry.crew = withSecondPilot(entry, secondName, ownName)
    }
    found.push(...validate(entry).map(text => second ? `First leg: ${text}` : text), ...(second ? validate(second).map(text => `Second leg: ${text}`) : []))
    if (entry.kind !== 'duty' && !plane.icaoType.trim()) found.push('Type is missing.')
    setErrors(found)
    if (found.length) {
      window.scrollTo(0, 0) // Die Meldungen stehen oben
      return
    }

    const renewed = entry.kind === 'fstd' ? updates.filter(u => u.apply) : []
    setSaving(true)
    try {
      if (entry.kind !== 'duty') await rememberAircraft(entry)
      if (second) await db.transaction('rw', db.flights, async () => { await saveFlight(entry); await saveFlight(second) })
      else await saveFlight(entry)
      if (signed) await saveSignature(entry.id, signed.png, signed.signedAt)
      for (const u of renewed)
        await saveExpiry({ ...u.expiry, id: u.isNew ? crypto.randomUUID() : u.expiry.id, expires: u.expires })
    } catch {
      setSaving(false)
      setErrors(['Saving failed. Your input is still here. Please try again.'])
      window.scrollTo(0, 0)
      return
    }
    syncSoon()
    const name = entry.kind === 'flight' ? `${entry.dep} – ${entry.arr}` : isPositioning(entry) ? `Positioning ${entry.dep} – ${entry.arr}${second ? ` – ${second.arr}` : ''}` : entry.kind === 'fstd' ? 'Simulator' : 'Duty'
    onSaved([`${name}, ${showDate(entry.date)}`, ...renewed.map(u => `${u.expiry.name} valid until ${showDate(u.expires)}`)].join('\n'))
    onClose()
  }

  async function rememberAircraft(entry: Flight) {
    const old = aircraft.find(a => a.id === entry.aircraftId)
    const next: Aircraft = {
      id: entry.aircraftId, updatedAt: '',
      registration: old?.registration ?? cleanRegistration(registration),
      manufacturer: plane.manufacturer.trim(), type: plane.type.trim(), icaoType: plane.icaoType.trim().toUpperCase(),
      fstd: entry.kind === 'fstd',
      operation: old?.operation ?? (entry.kind === 'flight' ? entry.operation : undefined),
      category: entry.kind === 'flight' ? category : old?.category,
    }
    if (!old || old.type !== next.type || old.icaoType !== next.icaoType || Boolean(old.fstd) !== next.fstd ||
        old.operation !== next.operation || (old.category ?? 'aeroplane') !== (next.category ?? 'aeroplane'))
      await saveAircraft(next)
  }

  async function remove() {
    if (!confirm('Delete this entry?')) return
    await deleteFlight(f.id)
    if (signature && !signature.deleted) await deleteSignature(f.id)
    await deleteTrack(f.id)
    syncSoon()
    onClose()
  }

  const code = { autoCapitalize: 'characters', autoCorrect: 'off', spellCheck: false } as const

  const shownRoles = roles.filter(([key]) => visible(key, key === role || Boolean(text[key])))
  const usedRoles = shownRoles.filter(([key]) => split || key === role || Boolean(text[key]))

  /** Dauer mit Knopf, der die gesamte Blockzeit übernimmt. */
  const line = (key: string, label: string, value: string, change?: (value: string) => void) => (
    <div className="field" key={key}>
      <label htmlFor={key}>{label}</label>
      {change && block > 0 && toMinutes(value) !== block && <button type="button" className="link" aria-label={`${label}: use total time`}
        onClick={() => change(formatMinutes(block))}>Total</button>}
      <input id={key} value={value} placeholder="0:00" readOnly={!change} onChange={e => change?.(e.target.value)} />
    </div>
  )
  const duration = (key: Duration, label: string) => key === 'night' && night !== null
    ? line(key, 'Night (auto)', text[key])
    : line(key, label, text[key], value => setManual({ ...manual, [key]: value }))
  const dutyTimes = <>
    <Field label="Duty start (UTC)">
      <TimeInput value={f.off} onChange={off => set({ off })} />
    </Field>
    <Field label="Duty end (UTC)">
      <TimeInput value={f.on} onChange={on => set({ on })} />
    </Field>
  </>
  const title = isPositioning(f) ? 'Positioning' : f.kind === 'duty' ? (flight ? 'Edit duty' : 'New duty')
    : flight ? 'Edit entry' : template ? 'Return flight' : 'New entry'

  return (
    <main className="form">
      <form onSubmit={submit} noValidate>
        <header>
          <button type="button" className="link" onClick={onClose}>Cancel</button>
          <h1>{title}</h1>
          <button className="primary" disabled={saving}>{saving ? 'Saving …' : 'Save'}</button>
        </header>

        {errors.length > 0 && <div className="card" role="alert"><strong>Not saved yet</strong>
          <ul className="errors">{errors.map(e => <li key={e}>{e}</li>)}</ul></div>}
        {flight?.draft && <p className="hint">{f.kind === 'duty' ? 'From your calendar. Once saved, calendar changes no longer update this duty.' : 'From your calendar. Saving confirms the flight.'}</p>}

        <div className="entry">
          <div>
            <section className="ticket">
              <div className="top">
                {f.kind === 'flight' && visible('flightNumber', Boolean(f.flightNumber)) && <Field label="Flight number">
                  <input {...code} value={f.flightNumber} onChange={e => set({ flightNumber: e.target.value })} />
                </Field>}
                {isPositioning(f) && <Field label="Flight or train number">
                  <input {...code} value={f.flightNumber} onChange={e => set({ flightNumber: e.target.value })} />
                </Field>}
                {f.kind === 'duty' && !isPositioning(f) && <Field label="Type of duty">
                  <select value={f.dutyType ?? 'ground'} onChange={e => set({ dutyType: e.target.value as DutyType })}>
                    {dutyTypes.filter(([key]) => key !== 'positioning').map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                </Field>}
                <div className="field" key="date">
                  <span>Date (UTC)</span>
                  <DateInput label="Date (UTC)" value={f.date} onChange={date => set({ date })} />
                </div>
                {f.kind !== 'duty' && <Field key="aircraft" label={f.kind === 'fstd' ? 'Simulator ID' : 'Registration'}>
                  <input {...code} list="registrations" value={registration} placeholder={f.kind === 'fstd' ? 'ID' : 'D-EABC'}
                    onChange={e => changeRegistration(e.target.value)} onBlur={registrationDone} />
                </Field>}
                {f.kind !== 'duty' && <Field key="type" label="Type (ICAO)">
                  <input {...code} value={plane.icaoType} placeholder="A339"
                    onChange={e => setPlane({ ...plane, icaoType: e.target.value })} />
                </Field>}
                <datalist id="registrations">
                  {aircraft.map(a => <option key={a.id} value={a.registration}>{a.icaoType}</option>)}
                </datalist>
              </div>

              <div className="part">
                {lookupText && <p className="hint" role="status">{lookupText}</p>}
                {f.kind === 'flight' && aircraftId && aircraftId === lastLookup.current && !storedCategory && !known && !stored && <Field label="Category (asked once per aircraft)">
                  <select value={askedCategory} onChange={e => setAskedCategory(e.target.value as Category)}>
                    {categories.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                </Field>}
                {f.kind === 'flight' && !sailplane && aircraftId && aircraftId === lastLookup.current && !stored && <Field label="Operation (asked once per aircraft)">
                  <select value={asked} onChange={e => setAsked(e.target.value as Operation | '')}>
                    <option value="">Please select</option>
                    {operations.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                </Field>}
                {f.kind === 'flight' && <>
                  <div className="leg">
                    <input {...code} aria-label="From (ICAO)" placeholder="From" value={f.dep} onChange={e => set({ dep: e.target.value })}
                      onBlur={() => set({ dep: toIcao(f.dep, airports) })} />
                    <i /><strong aria-label="Block time">{formatMinutes(block)}</strong><i />
                    <input {...code} aria-label="To (ICAO)" placeholder="To" value={f.arr} onChange={e => set({ arr: e.target.value })}
                      onBlur={() => set({ arr: toIcao(f.arr, airports) })} />
                  </div>
                  <div className="cells three">
                    <Field label="Report (UTC)">
                      <TimeInput value={f.report ?? ''} onChange={report => set({ report: report || undefined })} />
                    </Field>
                    <Field label={sailplane ? 'Take-off (UTC)' : 'Off-block (UTC)'}>
                      <TimeInput value={f.off} onChange={off => set({ off })} />
                    </Field>
                    <Field label={sailplane ? 'Landing (UTC)' : 'On-block (UTC)'}>
                      <TimeInput value={f.on} onChange={on => set({ on })} />
                    </Field>
                  </div>
                  {sailplane && <Field label="Launch method">
                    <select value={f.launch ?? ''} onChange={e => set({ launch: (e.target.value || undefined) as Launch | undefined })}>
                      <option value="">Please select</option>
                      {launchMethods.map(([key, label]) => <option key={key} value={key}>{label} ({key})</option>)}
                    </select>
                  </Field>}
                  {f.scheduled && (f.scheduled.off !== f.off || f.scheduled.on !== f.on) && <p className="hint">Scheduled: {f.scheduled.off} – {f.scheduled.on}</p>}
                  <ActualTimes flight={{ ...f, dep: toIcao(f.dep, airports) }} registration={registration}
                    onUse={({ off, on }) => set({ off, on })}
                    onRegistration={value => { changeRegistration(value); setAircraftFrom(value) }} />
                </>}
                {isPositioning(f) && <>
                  <div className="leg">
                    <input {...code} aria-label="From (ICAO)" placeholder="From" value={f.dep} onChange={e => set({ dep: e.target.value })} onBlur={() => set({ dep: toIcao(f.dep, airports) })} />
                    <i /><strong aria-label="Duration">{formatMinutes(block)}</strong><i />
                    <input {...code} key={next ? 'via' : 'to'} autoFocus={Boolean(next)} aria-label={next ? 'Via (ICAO)' : 'To (ICAO)'} placeholder={next ? 'Via' : 'To'} value={f.arr} onChange={e => set({ arr: e.target.value })} onBlur={() => set({ arr: toIcao(f.arr, airports) })} />
                  </div>
                  <div className="cells three">
                    <Field label="Report (UTC)"><TimeInput value={f.report ?? ''} onChange={report => set({ report: report || undefined })} /></Field>
                    <Field label="Departure (UTC)"><TimeInput value={f.off} onChange={off => set({ off })} /></Field>
                    <Field label="Arrival (UTC)"><TimeInput value={f.on} onChange={on => set({ on })} /></Field>
                  </div>
                  {misfitOf(f, legs) && <p className="hint bad" role="status">{misfitOf(f, legs)}</p>}
                  {!next && <button type="button" className="link" onClick={() => {
                    setOnward({ ...emptyFlight(), kind: 'duty', dutyType: 'positioning', date: '', arr: f.arr })
                    set({ arr: '' })
                  }}>Add a stop (via)</button>}
                  <p className="hint">You travel for your employer without flying yourself. Counts as duty time and for your meal allowance, not as flight time. Your way from home to your home base does not belong here.</p>
                </>}
                {f.kind !== 'flight' && !isPositioning(f) && <div className={f.kind === 'fstd' ? 'cells three' : 'cells'}>
                  {f.kind === 'fstd' && <Field label="Session time">
                    <input value={fstdTime} placeholder="0:00" onChange={e => setFstdTime(e.target.value)} />
                  </Field>}
                  {dutyTimes}
                  {f.kind === 'fstd' && (defaults.faa || faa.instrumentSimulated) && line('instrumentSimulated', 'Simulated instr.', faa.instrumentSimulated,
                    value => setFaa({ ...faa, instrumentSimulated: value }))}
                </div>}
              </div>

              {next && <div className="part" role="group" aria-label="Second leg">
                <div className="leg">
                  <input {...code} aria-label="Second leg from (ICAO)" placeholder="Via" value={next.dep} readOnly tabIndex={-1} />
                  <i /><strong aria-label="Duration of second leg">{formatMinutes(blockTime(next.off, next.on) ?? 0)}</strong><i />
                  <input {...code} aria-label="To (ICAO)" placeholder="To" value={next.arr} onChange={e => setNext({ arr: e.target.value })} onBlur={() => setNext({ arr: toIcao(next.arr, airports) })} />
                </div>
                <div className="cells onward">
                  <Field label="Flight or train number"><input {...code} value={next.flightNumber} onChange={e => setNext({ flightNumber: e.target.value })} /></Field>
                  <div className="field">
                    <span>Date (UTC)</span>
                    <DateInput label="Date of second leg (UTC)" near={f.date} value={next.date} onChange={date => setNext({ date })} />
                  </div>
                </div>
                <div className="cells three">
                  <Field label="Report (UTC)"><TimeInput value={next.report ?? ''} onChange={report => setNext({ report: report || undefined })} /></Field>
                  <Field label="Departure (UTC)"><TimeInput value={next.off} onChange={off => setNext({ off })} /></Field>
                  <Field label="Arrival (UTC)"><TimeInput value={next.on} onChange={on => setNext({ on })} /></Field>
                </div>
                {misfitOf(next, [...legs, f]) && <p className="hint bad" role="status">{misfitOf(next, [...legs, f])}</p>}
                <button type="button" className="link" onClick={() => { set({ arr: next.arr }); setOnward(undefined) }}>Remove stop</button>
              </div>}

              {f.kind === 'flight' && <div className="part">
                <div className="chips">
                  <Segments label="Function" value={role} onChange={changeRole} items={shownRoles} />
                  <Segments label="Pilot flying or monitoring" value={pf === undefined ? '' : pf ? 'pf' : 'pm'}
                    onChange={value => { setPf(value === 'pf'); setCounted(undefined) }}
                    items={[['pf', 'PF'], ['pm', 'PM']]} />
                </div>
                <div className="cells hours">
                  {usedRoles.map(([key, label]) => duration(key, label))}
                  {(role === 'copilot' || picus) && line('picus', 'PICUS', picus, changePicus)}
                  {visible('ifr', Boolean(text.ifr)) && duration('ifr', 'IFR')}
                  {duration('night', 'Night')}
                  {faaTimes.filter(([key]) => defaults.faa || faa[key]).map(([key, label]) => line(key, label, faa[key], value => setFaa({ ...faa, [key]: value })))}
                </div>
                {block > 0 && airports && night === null &&
                  <p className="hint">Night time not calculated: date or airport is missing or unknown. Please enter it, and check day and night below.</p>}
                {usedRoles.length < shownRoles.length &&
                  <button type="button" className="link" onClick={() => setSplit(true)}>Split time between functions</button>}
              </div>}

              {f.kind !== 'duty' && <div className="part">
                <div className="moves">
                  <span /><small>Day</small><small>Night</small>
                  {([['Take-offs', 'takeoffsDay', 'takeoffsNight'], ['Landings', 'landingsDay', 'landingsNight']] as const).map(([label, day, night]) =>
                    <Fragment key={label}>
                      <span>{label}</span>
                      <Stepper label={`${label} day`} value={movements[day] ?? 0} onChange={n => setCounted({ ...movements, [day]: n })} />
                      <Stepper label={`${label} night`} value={movements[night] ?? 0} onChange={n => setCounted({ ...movements, [night]: n })} />
                    </Fragment>)}
                </div>
                {f.kind === 'fstd'
                  ? <p className="hint">Only as pilot flying in a full flight simulator (FFS). Counts for the 90-day rule, not for your totals.</p>
                  : counted && pf !== undefined
                  ? <button type="button" className="link" onClick={() => setCounted(undefined)}>Count automatically</button>
                  : <p className={pf === undefined ? 'hint need' : 'hint'}>{pf === undefined ? 'Choose PF or PM to count automatically.' : 'Counted automatically, day or night by the sun.'}</p>}
              </div>}

              {f.kind === 'fstd' && <div className="part" key="checks">
                <h2>Checks passed</h2>
              <div className="checks">
                {checkKinds.map(([key, label]) => (
                  <label key={key}>
                    <input type="checkbox" checked={Boolean(f.checks?.includes(key))} onChange={() => toggleCheck(key)} />
                    <span>{label}<small>{key === 'lpc' ? 'Licence proficiency check' : 'Operator proficiency check'}</small></span>
                  </label>
                ))}
              </div>
              {updates.length > 0 && <CheckUpdates updates={updates}
                onChange={(id, patch) => setChanged({ ...changed, [id]: { ...changed[id], ...patch } })} />}
              {Boolean(flight?.checks?.length) && <p className="hint">Checks saved earlier have already changed your expiry dates. You can correct those under More &gt; Expiry dates.</p>}
              </div>}
            </section>
            {f.kind === 'flight' && belongs(track, { date: f.date, dep: toIcao(f.dep, airports) }) && <TrackMap track={track} />}
          </div>

          <div className="side">
            {f.kind !== 'duty' && <section className="card">
              <h2>Crew</h2>
              <div className={hasSecond ? 'cells' : undefined}>
                <Field label="PIC">
                  <input aria-label="Name of PIC" value={f.picName} onChange={e => set({ picName: e.target.value })} />
                </Field>
                {hasSecond && <Field label={f.kind === 'flight' && role === 'dual' ? 'Student pilot' : 'Co-pilot'}>
                  <input value={secondName} onChange={e => setSecond(e.target.value)} />
                </Field>}
              </div>
              {visible('crew', Boolean(shownCrew)) && <Field label="Crew (one person per line)">
                <textarea rows={Math.max(2, shownCrew.split('\n').length)} value={shownCrew} onChange={e => setOthers(e.target.value)} />
              </Field>}
            </section>}
            {f.kind !== 'duty' && <SignatureField title={f.kind === 'flight' ? 'Signature of PIC' : 'Signature'}
              name={f.kind === 'flight' ? f.picName.trim() : ''} isNew={Boolean(signed)}
              signature={signed ?? (signature?.deleted ? undefined : signature)}
              onSign={setSigned}
              onDelete={() => { if (signed) setSigned(undefined); else void deleteSignature(f.id).then(syncSoon) }} />}
            <section className="card" key="remarks">
              <h2>Remarks</h2>
              <textarea aria-label="Remarks" rows={2} placeholder="Add a note" value={f.remarks} onChange={e => set({ remarks: e.target.value })} />
            </section>
            {(f.kind !== 'duty' || (isPositioning(f) && !flight)) && <Segments label="Entry type" value={isPositioning(f) ? 'positioning' : f.kind}
              onChange={kind => { recognised.current = false; set(kind === 'positioning' ? { kind: 'duty', dutyType: 'positioning' } : { kind, dutyType: undefined }) }}
              items={[['flight', 'Flight'], ['fstd', 'Simulator'], ...(flight ? [] : [['positioning', 'Positioning'] as const])]} />}
            {flight && <button type="button" className="danger wide" onClick={remove}>Delete {f.kind === 'duty' ? 'duty' : 'entry'}</button>}
          </div>
        </div>
      </form>
    </main>
  )
}
