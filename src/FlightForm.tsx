import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { deleteFlight, saveAircraft, saveFlight } from './db'
import { lookupAircraft } from './lookup'
import { syncSoon } from './sync'
import { loadAirports, nightMinutes, toIcao, type Airports } from './night'
import {
  aircraftKey, blockTime, cleanRegistration, dutyTypes, emptyFlight, formatMinutes, looksLikeFstd, roles, toMinutes, validate,
  type Aircraft, type Defaults, type DutyType, type Flight, type Operation, type Optional, type Role,
} from './model'

const durations = [
  ...roles, ['night', 'Night'], ['ifr', 'IFR'],
] as const
type Duration = (typeof durations)[number][0]

const Field = ({ label, children }: { label: string; children: ReactNode }) =>
  <label className="field"><span>{label}</span>{children}</label>

export function FlightForm({ flight, duty, aircraft, defaults, onClose }: {
  flight: Flight | null
  duty: boolean // neuer Eintrag ist ein Dienst, kein Flug
  aircraft: Aircraft[]
  defaults: Defaults
  onClose: () => void
}) {
  const [f, setF] = useState<Flight>(() => flight ?? {
    ...emptyFlight(), flightNumber: defaults.flightNumber, dep: defaults.dep, arr: defaults.arr,
    ...(duty && { kind: 'duty' as const, flightNumber: '' }),
  })
  const known = aircraft.find(a => a.id === (flight ? flight.aircraftId : aircraftKey(defaults.registration)))
  const [registration, setRegistration] = useState(known?.registration ?? (flight ? flight.draft?.registration ?? '' : defaults.registration))
  const [plane, setPlane] = useState({
    manufacturer: known?.manufacturer ?? '', type: known?.type ?? '',
    icaoType: known?.icaoType ?? (flight ? flight.draft?.type ?? '' : defaults.type),
  })
  const [lookupText, setLookupText] = useState('')
  const lastLookup = useRef(aircraftKey(known?.registration ?? ''))
  // Von Hand geänderte und gespeicherte Dauern. Alle übrigen werden berechnet.
  const [manual, setManual] = useState<Partial<Record<Duration, string>>>(() => flight?.kind === 'flight' && !flight.draft
    ? Object.fromEntries(durations.filter(([key]) => key !== 'night' || flight.nightManual)
        .map(([key]) => [key, flight[key] ? formatMinutes(flight[key]) : '']))
    : {})
  const [role, setRole] = useState<Role | ''>(() => flight && !flight.draft
    ? roles.find(([key]) => flight[key] > 0)?.[0] ?? ''
    : defaults.role)
  const [airports, setAirports] = useState<Airports>()
  const [fstdTime, setFstdTime] = useState(flight?.kind === 'fstd' ? formatMinutes(flight.total) : '')
  const [errors, setErrors] = useState<string[]>([])

  const set = (patch: Partial<Flight>) => setF(old => ({ ...old, ...patch }))
  const block = blockTime(f.off, f.on) ?? 0

  useEffect(() => { loadAirports().then(setAirports, () => {}) }, [])
  useEffect(() => { if (!known && registration && f.kind !== 'duty') void registrationDone() }, [])

  const from = airports?.positions[toIcao(f.dep, airports)]
  const to = airports?.positions[toIcao(f.arr, airports)]
  const night = f.date && block && from && to ? nightMinutes(f.date, f.off, block, from, to) : null

  // Ausgeblendete Felder erscheinen trotzdem, wenn in diesem Eintrag etwas darin steht.
  const visible = (key: Optional, used = false) => used || !defaults.hidden?.includes(key)

  const text = Object.fromEntries(durations.map(([key]) => [key, manual[key] ?? (
    key === 'night' ? (night ? formatMinutes(night) : '')
      : key === role && block ? formatMinutes(block) : ''
  )])) as Record<Duration, string>

  function changeRole(next: Role | '') {
    const rest = { ...manual }
    for (const [key] of roles) delete rest[key]
    setManual(rest)
    setRole(next)
  }

  async function registrationDone() {
    const key = aircraftKey(registration)
    if (!key || key === lastLookup.current) return
    lastLookup.current = key
    const saved = aircraft.find(a => a.id === key)
    if (saved) {
      setRegistration(saved.registration)
      setPlane(saved)
      set({ kind: saved.fstd ? 'fstd' : 'flight' })
      setLookupText('')
      return
    }
    if (looksLikeFstd(registration)) {
      set({ kind: 'fstd' })
      setPlane({ manufacturer: '', type: '', icaoType: defaults.type })
      setLookupText('Recognised as a simulator. If that is wrong, change the entry type.')
      return
    }
    setPlane({ manufacturer: '', type: '', icaoType: flight?.draft?.type ?? defaults.type })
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

  async function submit(e: FormEvent) {
    e.preventDefault()
    const found: string[] = []
    let entry: Flight
    const aircraftId = aircraftKey(registration)
    if (f.kind === 'duty') {
      entry = { ...emptyFlight(), id: f.id, kind: 'duty', date: f.date, off: f.off, on: f.on, total: block,
        dutyType: f.dutyType ?? 'ground', flightNumber: f.flightNumber, remarks: f.remarks }
    } else if (f.kind === 'fstd') {
      if (Boolean(f.off) !== Boolean(f.on)) found.push('Enter both start and end of duty, or neither.')
      entry = { ...emptyFlight(), id: f.id, kind: 'fstd', date: f.date, aircraftId, off: f.off, on: f.on,
        remarks: f.remarks, total: toMinutes(fstdTime) ?? 0 }
    } else {
      const minutes = {} as Record<Duration, number>
      for (const [key, label] of durations) {
        const value = text[key].trim() ? toMinutes(text[key]) : 0
        if (value === null) found.push(`${label}: please enter as hours:minutes, for example 1:30.`)
        minutes[key] = value ?? 0
      }
      entry = { ...f, ...minutes, total: block, aircraftId, nightManual: manual.night !== undefined,
        dep: toIcao(f.dep, airports), arr: toIcao(f.arr, airports), picName: f.picName.trim(),
        flightNumber: f.flightNumber.trim().toUpperCase(), crew: (f.crew ?? '').trim(), draft: undefined }
    }
    found.push(...validate(entry))
    if (entry.kind !== 'duty' && !plane.icaoType.trim()) found.push('Type is missing.')
    setErrors(found)
    if (found.length) return

    if (entry.kind !== 'duty') await rememberAircraft(entry)
    await saveFlight(entry)
    syncSoon()
    onClose()
  }

  async function rememberAircraft(entry: Flight) {
    const old = aircraft.find(a => a.id === entry.aircraftId)
    const next: Aircraft = {
      id: entry.aircraftId, updatedAt: '',
      registration: old?.registration ?? cleanRegistration(registration),
      manufacturer: plane.manufacturer.trim(), type: plane.type.trim(), icaoType: plane.icaoType.trim().toUpperCase(),
      fstd: entry.kind === 'fstd',
    }
    if (!old || old.type !== next.type || old.icaoType !== next.icaoType || Boolean(old.fstd) !== next.fstd)
      await saveAircraft(next)
  }

  async function remove() {
    if (!confirm('Delete this entry?')) return
    await deleteFlight(f.id)
    syncSoon()
    onClose()
  }

  const code = { autoCapitalize: 'characters', autoCorrect: 'off', spellCheck: false } as const

  return (
    <main className="form">
      <form onSubmit={submit} noValidate>
        <header>
          <h1>{f.kind === 'duty' ? flight ? 'Edit duty' : 'New duty' : flight ? 'Edit entry' : 'New entry'}</h1>
          <button type="button" onClick={onClose}>Cancel</button>
        </header>

        {flight?.draft && <p className="hint">From your calendar. Adjust the times if they differ from the schedule. {f.kind === 'duty' ? 'Once saved, calendar changes no longer update this duty.' : 'Saving confirms the flight.'}</p>}

        <section className="card">
        <div className="grid">
          {f.kind !== 'duty' && <><Field label="Registration">
            <input {...code} list="registrations" value={registration} placeholder="D-EABC"
              onChange={e => setRegistration(e.target.value)} onBlur={registrationDone} />
          </Field>
          <Field label="Type (ICAO)">
            <input {...code} value={plane.icaoType} placeholder="A339"
              onChange={e => setPlane({ ...plane, icaoType: e.target.value })} />
          </Field></>}
          {f.kind !== 'duty' && <Field label="Entry type">
            <select value={f.kind} onChange={e => set({ kind: e.target.value as Flight['kind'] })}>
              <option value="flight">Flight</option>
              <option value="fstd">Simulator (FSTD)</option>
            </select>
          </Field>}
          <Field label="Date (UTC)">
            <input type="date" value={f.date} onChange={e => set({ date: e.target.value })} />
          </Field>
          {f.kind === 'fstd' && <Field label="Session time (h:mm)">
            <input value={fstdTime} placeholder="0:00" onChange={e => setFstdTime(e.target.value)} />
          </Field>}
          {f.kind === 'duty' && <Field label="Duty">
            <select value={f.dutyType ?? 'ground'} onChange={e => set({ dutyType: e.target.value as DutyType })}>
              {dutyTypes.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </Field>}
          {f.kind !== 'flight' && <>
            <Field label="Duty start (UTC)">
              <input type="time" value={f.off} onChange={e => set({ off: e.target.value })} />
            </Field>
            <Field label="Duty end (UTC)">
              <input type="time" value={f.on} onChange={e => set({ on: e.target.value })} />
            </Field>
          </>}
          {f.kind === 'flight' && visible('flightNumber', Boolean(f.flightNumber)) && <Field label="Flight number">
            <input {...code} value={f.flightNumber} onChange={e => set({ flightNumber: e.target.value })} />
          </Field>}
        </div>
        <datalist id="registrations">
          {aircraft.map(a => <option key={a.id} value={a.registration}>{a.icaoType}</option>)}
        </datalist>
        {lookupText && <p className="hint" role="status">{lookupText}</p>}
        </section>

        {f.kind === 'flight' && (
          <>
            <section className="card">
            <h2>Route and block times (UTC)</h2>
            <div className="grid">
              <Field label="From (ICAO)">
                <input {...code} value={f.dep} onChange={e => set({ dep: e.target.value })}
                  onBlur={() => set({ dep: toIcao(f.dep, airports) })} />
              </Field>
              <Field label="To (ICAO)">
                <input {...code} value={f.arr} onChange={e => set({ arr: e.target.value })}
                  onBlur={() => set({ arr: toIcao(f.arr, airports) })} />
              </Field>
              {f.scheduled && <>
                <p className="planned"><small>Scheduled off-block</small>{f.scheduled.off}</p>
                <p className="planned"><small>Scheduled on-block</small>{f.scheduled.on}</p>
              </>}
              <Field label="Report time">
                <input type="time" value={f.report ?? ''} onChange={e => set({ report: e.target.value || undefined })} />
              </Field>
              <span />
              <Field label="Actual off-block">
                <input type="time" value={f.off} onChange={e => set({ off: e.target.value })} />
              </Field>
              <Field label="Actual on-block">
                <input type="time" value={f.on} onChange={e => set({ on: e.target.value })} />
              </Field>
            </div>
            <p className="total">Total time <strong>{formatMinutes(block)}</strong></p>

            </section>

            <section className="card">
            <h2>Times</h2>
            <div className="grid">
              <Field label="Operation">
                <select value={f.operation} onChange={e => set({ operation: e.target.value as Operation })}>
                  <option value="SP_SE">Single-pilot, single-engine</option>
                  <option value="SP_ME">Single-pilot, multi-engine</option>
                  <option value="MP">Multi-pilot</option>
                </select>
              </Field>
              <Field label="Function">
                <select value={role} onChange={e => changeRole(e.target.value as Role | '')}>
                  <option value="">Please select</option>
                  {roles.filter(([key]) => visible(key, key === role))
                    .map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
              </Field>
              <Field label="Name of PIC">
                <input value={f.picName} onChange={e => set({ picName: e.target.value })} />
              </Field>
              {durations.filter(([key]) => key === 'night' || visible(key, Boolean(text[key]))).map(([key, label]) => (
                <div className="field" key={key}>
                  <label htmlFor={key}>{key === 'night' && manual.night === undefined ? 'Night (automatic)' : label}</label>
                  <div className="row">
                    <input id={key} value={text[key]} placeholder="0:00"
                      onChange={e => setManual({ ...manual, [key]: e.target.value })} />
                    {key !== 'night'
                      ? <button type="button" disabled={!block} aria-label={`${label}: use total time`}
                          onClick={() => setManual({ ...manual, [key]: formatMinutes(block) })}>Total</button>
                      : manual.night !== undefined &&
                        <button type="button" onClick={() => setManual({ ...manual, night: undefined })}>Automatic</button>}
                  </div>
                </div>
              ))}
              <Field label="Landings day">
                <input type="number" min="0" inputMode="numeric" value={f.landingsDay}
                  onChange={e => set({ landingsDay: Math.max(0, Math.trunc(Number(e.target.value))) })} />
              </Field>
              <Field label="Landings night">
                <input type="number" min="0" inputMode="numeric" value={f.landingsNight}
                  onChange={e => set({ landingsNight: Math.max(0, Math.trunc(Number(e.target.value))) })} />
              </Field>
            </div>
            {block > 0 && airports && night === null &&
              <p className="hint">Night time not calculated: date or airport is missing or unknown.</p>}
            {visible('crew', Boolean(f.crew)) && <Field label="Crew (one person per line)">
              <textarea rows={4} value={f.crew ?? ''} onChange={e => set({ crew: e.target.value })} />
            </Field>}
            </section>
          </>
        )}

        <section className="card">
        <Field label="Remarks">
          <textarea rows={3} value={f.remarks} onChange={e => set({ remarks: e.target.value })} />
        </Field>

        </section>

        {flight && <button type="button" className="danger wide" onClick={remove}>Delete</button>}
        <div className="actions">
          {errors.length > 0 && <ul className="errors" role="alert">{errors.map(e => <li key={e}>{e}</li>)}</ul>}
          <button className="primary wide">Save</button>
        </div>
      </form>
    </main>
  )
}
