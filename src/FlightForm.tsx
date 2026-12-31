import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, deleteFlight, deleteSignature, saveExpiry, saveSignature, saveAircraft, saveFlight } from './db'
import { lookupAircraft } from './lookup'
import { syncSoon } from './sync'
import { SignatureField, type NewSignature } from './SignatureField'
import { CheckUpdates } from './CheckUpdates'
import { checkKinds, proposeUpdates, type Check, type Update } from './checks'
import { DateInput } from './DateInput'
import { TimeInput } from './TimeInput'
import { Segments } from './ui'
import { loadAirports, nightMinutes, nightMovements, toIcao, type Airports } from './night'
import {
  aircraftKey, blockTime, cleanRegistration, dutyTypes, emptyFlight, formatMinutes, looksLikeFstd, operationOf, operations, otherCrew, picusTime, roles, secondPilot, showDate, toMinutes,
  validate, withSecondPilot,
  type Aircraft, type Defaults, type DutyType, type Expiry, type Flight, type Operation, type Optional, type Role,
} from './model'

const durations = [
  ...roles, ['night', 'Night'], ['ifr', 'IFR'],
] as const
type Duration = (typeof durations)[number][0]

const movementKeys = ['takeoffsDay', 'takeoffsNight', 'landingsDay', 'landingsNight'] as const
type Movements = Partial<Pick<Flight, (typeof movementKeys)[number]>>
const movementsOf = (f: Flight): Movements => Object.fromEntries(movementKeys.map(key => [key, f[key]]))

const Field = ({ label, children }: { label: string; children: ReactNode }) =>
  <label className="field"><span>{label}</span>{children}</label>

function Stepper({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  return (
    <div className="stepper" role="group" aria-label={label}>
      <span>{label}</span>
      <button type="button" aria-label={`${label}: one less`} disabled={value <= 0} onClick={() => onChange(value - 1)}>−</button>
      <input type="number" min="0" inputMode="numeric" aria-label={label} value={value}
        onChange={e => onChange(Math.max(0, Math.trunc(Number(e.target.value))))} />
      <button type="button" aria-label={`${label}: one more`} onClick={() => onChange(value + 1)}>+</button>
    </div>
  )
}

/** Seiten des Eintrags. Dienste passen auf eine und brauchen keine Reiter. */
type Page = 'main' | 'hours' | 'crew' | 'checks' | 'sign'
const pages: Record<Flight['kind'], [Page, string][]> = {
  flight: [['main', 'Flight'], ['hours', 'Hours'], ['crew', 'Crew'], ['sign', 'Sign']],
  fstd: [['main', 'Session'], ['checks', 'Checks'], ['sign', 'Sign']],
  duty: [],
}

const saveFailed = 'Saving failed. Your input is still here. Please try again.'

/** Seite, auf der sich eine Meldung beheben lässt. */
function pageOf(error: string): Page {
  if (error.startsWith('Name of PIC')) return 'crew'
  if (error.startsWith('A new expiry date')) return 'checks'
  return /^Function time|hours:minutes|longer than the total/.test(error) ? 'hours' : 'main'
}

export function FlightForm({ flight, template, duty, aircraft, flights, defaults, expiries, onClose, onSaved }: {
  flight: Flight | null
  template?: Flight // Vorlage für einen neuen Flug, zum Beispiel den Rückflug
  duty: boolean // neuer Eintrag ist ein Dienst, kein Flug
  aircraft: Aircraft[]
  flights: Flight[]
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
  const [pf, setPf] = useState(flight?.pf)
  // Von Hand gezählte Starts und Landungen. Ältere Einträge ohne PF/PM behalten ihre Werte.
  const [counted, setCounted] = useState<Movements | undefined>(() =>
    flight?.kind === 'flight' && !flight.draft && (flight.pf === undefined || flight.movementsManual) ? movementsOf(flight) : undefined)
  const [role, setRole] = useState<Role | ''>(() => source && !source.draft
    ? roles.find(([key]) => source[key] > 0)?.[0] ?? ''
    : defaults.role)
  const signature = useLiveQuery(async () => flight ? db.signatures.get(flight.id) : undefined, [flight?.id])
  const [signed, setSigned] = useState<NewSignature>() // gesetzt, aber noch nicht mit dem Eintrag gespeichert
  const [airports, setAirports] = useState<Airports>()
  const [fstdTime, setFstdTime] = useState(flight?.kind === 'fstd' ? formatMinutes(flight.total) : '')
  const [split, setSplit] = useState(false) // Zeit auf mehrere Funktionen verteilen
  // Zweiter Pilot, solange von Hand geändert. Sonst aus der Crew oder der eigene Name.
  const [second, setSecond] = useState<string>()
  // Crew ohne den eigenen Namen, solange von Hand geändert.
  const [others, setOthers] = useState<string>()
  const [errors, setErrors] = useState<string[]>([])
  const [page, setPage] = useState<Page>('main')
  const [saving, setSaving] = useState(false)
  const recognised = useRef(false) // Art des Eintrags stammt aus der Kennung
  // Von Hand geänderte Vorschläge für Ablaufdaten, je Nachweis.
  const [changed, setChanged] = useState<Record<string, Partial<Update>>>({})
  // Bereits gespeicherte Checks haben ihre Ablaufdaten schon geändert.
  const newChecks = f.kind === 'fstd' ? (f.checks ?? []).filter(c => !flight?.checks?.includes(c)) : []
  const updates = f.date ? newChecks.flatMap(c => proposeUpdates(c, f.date, plane.icaoType, expiries))
    .map((u): Update => ({ ...u, ...changed[u.expiry.id] })) : []

  const set = (patch: Partial<Flight>) => setF(old => ({ ...old, ...patch }))
  const block = blockTime(f.off, f.on) ?? 0

  useEffect(() => { setErrors([]); setPage('main') }, [f.kind]) // Meldungen und Seiten gelten nur für eine Art von Eintrag
  useEffect(() => { loadAirports().then(setAirports, () => {}) }, [])
  useEffect(() => { if (!known && registration && f.kind !== 'duty') void registrationDone() }, [])

  const from = airports?.positions[toIcao(f.dep, airports)]
  const to = airports?.positions[toIcao(f.arr, airports)]
  const night = f.date && block && from && to ? nightMinutes(f.date, f.off, block, from, to) : null
  const dark = f.date && block && from && to ? nightMovements(f.date, f.off, block, from, to) : null
  const flown = pf ? 1 : 0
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
  const operation = stored ?? asked

  // Die Nachtzeit wird immer berechnet. Nur ohne bekannte Flugplätze lässt sie sich eintragen.
  // Flugzeuge mit zwei Piloten (MP) fliegen in der Regel ganz nach IFR, änderbar.
  const own = Math.max(0, block - (role === 'copilot' ? toMinutes(picus) ?? 0 : 0))
  const text = Object.fromEntries(durations.map(([key]) => [key, key === 'night' && night !== null ? formatMinutes(night)
    : manual[key] ?? (key === role && own ? formatMinutes(own) : key === 'ifr' && operation === 'MP' && block ? formatMinutes(block) : '')])) as Record<Duration, string>

  const ownName = defaults.ownName ?? ''
  const hasSecond = role === 'copilot' || role === 'dual'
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

  function show(next: Page) {
    setPage(next)
    window.scrollTo(0, 0)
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

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (saving) return
    const found: string[] = []
    if (e.currentTarget.querySelector('[data-wrong]')) found.push('A time is not valid. Please enter it as hh:mm, for example 09:55.')
    let entry: Flight
    if (f.kind === 'duty') {
      entry = { ...emptyFlight(), id: f.id, kind: 'duty', date: f.date, off: f.off, on: f.on, total: block,
        dutyType: f.dutyType ?? 'ground', flightNumber: f.flightNumber, remarks: f.remarks }
    } else if (f.kind === 'fstd') {
      if (Boolean(f.off) !== Boolean(f.on)) found.push('Enter both start and end of duty, or neither.')
      entry = { ...emptyFlight(), id: f.id, kind: 'fstd', date: f.date, aircraftId, off: f.off, on: f.on,
        remarks: f.remarks, total: toMinutes(fstdTime) ?? 0, ...(f.checks?.length && { checks: f.checks }) }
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
      // Der eigene Name ist im Feld ausgeblendet, bleibt aber gespeichert.
      const ownLines = (f.crew ?? '').split('\n').filter(line => line.trim() && !otherCrew({ ...f, crew: line }, ownName))
      if (!operation) found.push('Operation is missing. It is asked only once per aircraft.')
      entry = { ...f, ...minutes, ...movements, pf, movementsManual: counted !== undefined, picus: picusMinutes ?? 0, operation: operation || f.operation, total: block, aircraftId, nightManual: night === null && minutes.night > 0,
        dep: toIcao(f.dep, airports), arr: toIcao(f.arr, airports), picName: f.picName.trim(),
        flightNumber: f.flightNumber.trim().toUpperCase(), crew: others === undefined ? (f.crew ?? '').trim() : [others.trim(), ...ownLines].filter(Boolean).join('\n'), draft: undefined }
      if (hasSecond) entry.crew = withSecondPilot(entry, secondName, ownName)
    }
    found.push(...validate(entry))
    if (entry.kind !== 'duty' && !plane.icaoType.trim()) found.push('Type is missing.')
    setErrors(found)
    if (found.length) {
      if (!found.some(error => pageOf(error) === page)) show(pageOf(found[0]))
      return
    }

    const renewed = entry.kind === 'fstd' ? updates.filter(u => u.apply) : []
    setSaving(true)
    try {
      if (entry.kind !== 'duty') await rememberAircraft(entry)
      await saveFlight(entry)
      if (signed) await saveSignature(entry.id, signed.png, signed.signedAt)
      for (const u of renewed)
        await saveExpiry({ ...u.expiry, id: u.isNew ? crypto.randomUUID() : u.expiry.id, expires: u.expires })
    } catch {
      setSaving(false)
      setErrors([saveFailed])
      return
    }
    syncSoon()
    const name = entry.kind === 'flight' ? `${entry.dep} – ${entry.arr}` : entry.kind === 'fstd' ? 'Simulator' : 'Duty'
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
    }
    if (!old || old.type !== next.type || old.icaoType !== next.icaoType || Boolean(old.fstd) !== next.fstd ||
        old.operation !== next.operation)
      await saveAircraft(next)
  }

  async function remove() {
    if (!confirm('Delete this entry?')) return
    await deleteFlight(f.id)
    if (signature && !signature.deleted) await deleteSignature(f.id)
    syncSoon()
    onClose()
  }

  const code = { autoCapitalize: 'characters', autoCorrect: 'off', spellCheck: false } as const

  const shownRoles = roles.filter(([key]) => visible(key, key === role || Boolean(text[key])))
  const usedRoles = shownRoles.filter(([key]) => split || key === role || Boolean(text[key]))

  /** Dauer als Zeile. Der Knopf übernimmt die gesamte Blockzeit. */
  const line = (key: string, label: string, value: string, change?: (value: string) => void) => (
    <div className="field" key={key}>
      <label htmlFor={key}>{label}</label>
      {change && <button type="button" className="link" disabled={!block} aria-label={`${label}: use total time`}
        onClick={() => change(formatMinutes(block))}>Total</button>}
      <input id={key} className="hours" value={value} placeholder="0:00" readOnly={!change} onChange={e => change?.(e.target.value)} />
    </div>
  )
  const duration = (key: Duration, label: string) => key === 'night' && night !== null
    ? line(key, 'Night (automatic)', text[key])
    : line(key, label, text[key], value => setManual({ ...manual, [key]: value }))
  const date = (
    <div className="field">
      <span>Date (UTC)</span>
      <DateInput label="Date (UTC)" value={f.date} onChange={date => set({ date })} />
    </div>
  )
  const dutyTimes = <>
    <Field label="Duty start (UTC)">
      <TimeInput value={f.off} onChange={off => set({ off })} />
    </Field>
    <Field label="Duty end (UTC)">
      <TimeInput value={f.on} onChange={on => set({ on })} />
    </Field>
  </>
  const title = f.kind === 'duty' ? (flight ? 'Edit duty' : 'New duty')
    : flight ? 'Edit entry' : template ? 'Return flight' : 'New entry'

  // Punkt am Reiter: Dort fehlt etwas. Ohne PF oder PM zählt der Flug keine Starts und Landungen.
  const marked = new Set(errors.filter(e => e !== saveFailed).map(pageOf))
  if (f.kind === 'flight' && pf === undefined && !counted) marked.add('hours')
  const hidden = (name: Page) => f.kind !== 'duty' && page !== name

  return (
    <main className="form">
      <form onSubmit={submit} noValidate>
        <header>
          <button type="button" className="link" onClick={onClose}>Cancel</button>
          <h1>{title}</h1>
          <span />
        </header>

        {f.kind !== 'duty' && <>
          <section className="card summary">
            <p><small>{[f.date && showDate(f.date), f.kind === 'flight' && f.flightNumber].filter(Boolean).join(' · ')}</small>
              <strong>{f.kind === 'flight' ? formatMinutes(block) : fstdTime || '0:00'}</strong></p>
            {f.kind === 'flight'
              ? <div><b>{f.dep || '····'}</b><i /><b>{f.arr || '····'}</b></div>
              : <div><b>Simulator</b></div>}
          </section>
          <Segments label="Section" value={page} onChange={show} marked={marked} items={pages[f.kind]} />
        </>}

        <div hidden={hidden('main')}>
          {flight?.draft && <p className="hint">From your calendar. Adjust the times if they differ from the schedule. {f.kind === 'duty' ? 'Once saved, calendar changes no longer update this duty.' : 'Saving confirms the flight.'}</p>}

          {f.kind === 'flight' && <section className="card rows">
            {date}
            {visible('flightNumber', Boolean(f.flightNumber)) && <Field label="Flight number">
              <input {...code} value={f.flightNumber} onChange={e => set({ flightNumber: e.target.value })} />
            </Field>}
          </section>}

          {f.kind === 'fstd' && <section className="card rows">
            {date}
            <Field label="Session time (h:mm)">
              <input value={fstdTime} placeholder="0:00" onChange={e => setFstdTime(e.target.value)} />
            </Field>
            {dutyTimes}
          </section>}

          {f.kind === 'duty' && <section className="card rows">
            <Field label="Type of duty">
              <select value={f.dutyType ?? 'ground'} onChange={e => set({ dutyType: e.target.value as DutyType })}>
                {dutyTypes.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </Field>
            {date}
            {dutyTimes}
          </section>}

          {f.kind !== 'duty' && <div key="aircraft">
            <h2>{f.kind === 'fstd' ? 'Simulator' : 'Aircraft'}</h2>
            <section className="card rows">
              <Field label={f.kind === 'fstd' ? 'Simulator ID' : 'Registration'}>
                <input {...code} list="registrations" value={registration} placeholder={f.kind === 'fstd' ? '' : 'D-EABC'}
                  onChange={e => changeRegistration(e.target.value)} onBlur={registrationDone} />
              </Field>
              <Field label="Type (ICAO)">
                <input {...code} value={plane.icaoType} placeholder="A339"
                  onChange={e => setPlane({ ...plane, icaoType: e.target.value })} />
              </Field>
              {f.kind === 'flight' && aircraftId && aircraftId === lastLookup.current && !stored && <Field label="Operation (asked once per aircraft)">
                <select value={asked} onChange={e => setAsked(e.target.value as Operation | '')}>
                  <option value="">Please select</option>
                  {operations.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
              </Field>}
              {lookupText && <p className="hint" role="status">{lookupText}</p>}
            </section>
            <datalist id="registrations">
              {aircraft.map(a => <option key={a.id} value={a.registration}>{a.icaoType}</option>)}
            </datalist>
          </div>}

          {f.kind === 'flight' && <>
            <h2>Route</h2>
            <section className="card rows">
              <Field label="From (ICAO)">
                <input {...code} value={f.dep} onChange={e => set({ dep: e.target.value })}
                  onBlur={() => set({ dep: toIcao(f.dep, airports) })} />
              </Field>
              <Field label="To (ICAO)">
                <input {...code} value={f.arr} onChange={e => set({ arr: e.target.value })}
                  onBlur={() => set({ arr: toIcao(f.arr, airports) })} />
              </Field>
            </section>
            <h2>Times (UTC)</h2>
            <section className="card rows">
              <Field label="Report">
                <TimeInput value={f.report ?? ''} onChange={report => set({ report: report || undefined })} />
              </Field>
              <Field label="Off-block">
                <TimeInput value={f.off} onChange={off => set({ off })} />
              </Field>
              <Field label="On-block">
                <TimeInput value={f.on} onChange={on => set({ on })} />
              </Field>
              {f.scheduled && <p className="hint">Scheduled: {f.scheduled.off} – {f.scheduled.on}</p>}
            </section>
          </>}

          {f.kind !== 'duty' && <div key="type">
            <h2>Entry type</h2>
            <Segments label="Entry type" value={f.kind} onChange={kind => { recognised.current = false; set({ kind }) }}
              items={[['flight', 'Flight'], ['fstd', 'Simulator']]} />
          </div>}
        </div>

        {f.kind === 'flight' && <div hidden={hidden('hours')}>
          <h2>Function and hours</h2>
          <Segments label="Function" value={role} onChange={changeRole} items={shownRoles} />
          <section className="card rows">
            {usedRoles.map(([key, label]) => duration(key, label))}
            {(role === 'copilot' || picus) && line('picus', 'PICUS', picus, changePicus)}
            {duration('night', 'Night')}
            {visible('ifr', Boolean(text.ifr)) && duration('ifr', 'IFR')}
            {block > 0 && airports && night === null &&
              <p className="hint">Night time not calculated: date or airport is missing or unknown. Please enter it, and check day and night below.</p>}
          </section>
          {usedRoles.length < shownRoles.length &&
            <button type="button" className="link" onClick={() => setSplit(true)}>Split time between functions</button>}

          <h2>Take-offs and landings</h2>
          <Segments label="Pilot flying or monitoring" value={pf === undefined ? '' : pf ? 'pf' : 'pm'}
            onChange={value => { setPf(value === 'pf'); setCounted(undefined) }}
            items={[['pf', 'PF (flying)'], ['pm', 'PM (monitoring)']]} />
          <section className="card rows">
            {([['takeoffsDay', 'Take-offs day'], ['takeoffsNight', 'Take-offs night'],
              ['landingsDay', 'Landings day'], ['landingsNight', 'Landings night']] as const).map(([key, label]) =>
              <Stepper key={key} label={label} value={movements[key] ?? 0} onChange={n => setCounted({ ...movements, [key]: n })} />)}
            {!(counted && pf !== undefined) &&
              <p className="hint">{pf === undefined ? 'Choose PF or PM to count automatically.' : 'Counted automatically, day or night by the sun at off-block and on-block.'}</p>}
          </section>
          {counted && pf !== undefined &&
            <button type="button" className="link" onClick={() => setCounted(undefined)}>Count automatically</button>}
        </div>}

        {f.kind === 'flight' && <div hidden={hidden('crew')}>
          <section className="card">
            <Field label="Name of PIC">
              <input value={f.picName} onChange={e => set({ picName: e.target.value })} />
            </Field>
            {hasSecond && <Field label={role === 'dual' ? 'Name of student pilot' : 'Name of co-pilot'}>
              <input value={secondName} onChange={e => setSecond(e.target.value)} />
            </Field>}
            {visible('crew', Boolean(shownCrew)) && <Field label="Crew (one person per line)">
              <textarea rows={Math.max(4, shownCrew.split('\n').length + 1)} value={shownCrew} onChange={e => setOthers(e.target.value)} />
            </Field>}
          </section>
        </div>}

        {f.kind === 'fstd' && <div hidden={hidden('checks')}>
          <h2>Checks passed</h2>
          <section className="card">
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
          </section>
        </div>}

        <div hidden={hidden('sign')}>
          {f.kind !== 'duty' && <SignatureField title={f.kind === 'flight' ? 'Signature of PIC' : 'Signature'}
            name={f.kind === 'flight' ? f.picName.trim() : ''} isNew={Boolean(signed)}
            signature={signed ?? (signature?.deleted ? undefined : signature)}
            onSign={setSigned}
            onDelete={() => { if (signed) setSigned(undefined); else void deleteSignature(f.id).then(syncSoon) }} />}
          <section className="card">
            <h2>Remarks</h2>
            <textarea aria-label="Remarks" rows={3} value={f.remarks} onChange={e => set({ remarks: e.target.value })} />
          </section>
          {flight && <button type="button" className="danger wide" onClick={remove}>Delete {f.kind === 'duty' ? 'duty' : 'entry'}</button>}
        </div>

        <div className="actions">
          {errors.length > 0 && <div role="alert"><strong>Not saved yet</strong>
            <ul className="errors">{(f.kind === 'duty' ? errors : errors.filter(e => e === saveFailed || pageOf(e) === page)).map(e => <li key={e}>{e}</li>)}</ul>
            {f.kind !== 'duty' && errors.some(e => e !== saveFailed && pageOf(e) !== page) && <p className="hint">More to complete on the pages marked with a dot.</p>}</div>}
          <button className="primary wide" disabled={saving}>{saving ? 'Saving …' : 'Save'}</button>
        </div>
      </form>
    </main>
  )
}
