import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { deleteFlight, saveAircraft, saveFlight } from './db'
import { lookupAircraft } from './lookup'
import { syncSoon } from './sync'
import { loadAirports, nightMinutes, type Position } from './night'
import {
  aircraftKey, blockTime, cleanRegistration, emptyFlight, formatMinutes, roles, toMinutes, validate,
  type Aircraft, type Defaults, type Flight, type Operation, type Role,
} from './model'

const durations = [
  ...roles, ['night', 'Nacht'], ['ifr', 'IFR'],
] as const
type Duration = (typeof durations)[number][0]

const Field = ({ label, children }: { label: string; children: ReactNode }) =>
  <label className="field"><span>{label}</span>{children}</label>

export function FlightForm({ flight, aircraft, defaults, onClose }: {
  flight: Flight | null
  aircraft: Aircraft[]
  defaults: Defaults
  onClose: () => void
}) {
  const [f, setF] = useState<Flight>(() => flight ?? {
    ...emptyFlight(), flightNumber: defaults.flightNumber, dep: defaults.dep, arr: defaults.arr,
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
    ? Object.fromEntries(durations.map(([key]) => [key, flight[key] ? formatMinutes(flight[key]) : '']))
    : {})
  const [role, setRole] = useState<Role | ''>(() => flight && !flight.draft
    ? roles.find(([key]) => flight[key] > 0)?.[0] ?? ''
    : defaults.role)
  const [airports, setAirports] = useState<Record<string, Position>>()
  const [fstdTime, setFstdTime] = useState(flight?.kind === 'fstd' ? formatMinutes(flight.total) : '')
  const [errors, setErrors] = useState<string[]>([])

  const set = (patch: Partial<Flight>) => setF(old => ({ ...old, ...patch }))
  const block = blockTime(f.off, f.on) ?? 0

  useEffect(() => { loadAirports().then(setAirports, () => {}) }, [])
  useEffect(() => { if (!known && registration) void registrationDone() }, [])

  const from = airports?.[f.dep.trim().toUpperCase()]
  const to = airports?.[f.arr.trim().toUpperCase()]
  const night = f.date && block && from && to ? nightMinutes(f.date, f.off, block, from, to) : null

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
      setLookupText('')
      return
    }
    setPlane({ manufacturer: '', type: '', icaoType: flight?.draft?.type ?? defaults.type })
    setLookupText('Typ wird abgefragt …')
    const result = await lookupAircraft(cleanRegistration(registration))
    if (lastLookup.current !== key) return
    if (result.status === 'found') {
      setPlane(result)
      setLookupText('Typ von adsbdb.com übernommen. Bitte prüfen.')
    } else {
      setLookupText(result.status === 'unknown'
        ? 'Kennung nicht gefunden. Bitte Typ eintragen oder prüfen.'
        : 'Abfrage nicht möglich. Bitte Typ eintragen oder prüfen.')
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const found: string[] = []
    let entry: Flight
    if (f.kind === 'fstd') {
      entry = { ...emptyFlight(), id: f.id, kind: 'fstd', date: f.date, fstdType: f.fstdType.trim(),
        remarks: f.remarks, total: toMinutes(fstdTime) ?? 0 }
    } else {
      const minutes = {} as Record<Duration, number>
      for (const [key, label] of durations) {
        const value = text[key].trim() ? toMinutes(text[key]) : 0
        if (value === null) found.push(`${label}: Bitte als Stunden:Minuten eintragen, zum Beispiel 1:30.`)
        minutes[key] = value ?? 0
      }
      entry = { ...f, ...minutes, total: block, aircraftId: aircraftKey(registration),
        dep: f.dep.trim().toUpperCase(), arr: f.arr.trim().toUpperCase(), picName: f.picName.trim(),
        flightNumber: f.flightNumber.trim().toUpperCase(), fstdType: '', crew: (f.crew ?? '').trim(), draft: undefined }
    }
    found.push(...validate(entry))
    if (entry.kind === 'flight' && !plane.icaoType.trim()) found.push('Flugzeugtyp fehlt.')
    setErrors(found)
    if (found.length) return

    if (entry.kind === 'flight') {
      const old = aircraft.find(a => a.id === entry.aircraftId)
      const next = {
        id: entry.aircraftId, updatedAt: '',
        registration: old?.registration ?? cleanRegistration(registration),
        manufacturer: plane.manufacturer.trim(), type: plane.type.trim(), icaoType: plane.icaoType.trim().toUpperCase(),
      }
      if (!old || old.type !== next.type || old.manufacturer !== next.manufacturer || old.icaoType !== next.icaoType)
        await saveAircraft(next)
    }
    await saveFlight(entry)
    syncSoon()
    onClose()
  }

  async function remove() {
    if (!confirm('Diesen Eintrag löschen?')) return
    await deleteFlight(f.id)
    syncSoon()
    onClose()
  }

  const code = { autoCapitalize: 'characters', autoCorrect: 'off', spellCheck: false } as const

  return (
    <main>
      <form onSubmit={submit} noValidate>
        <header>
          <h1>{flight ? 'Eintrag bearbeiten' : 'Neuer Eintrag'}</h1>
          <button type="button" onClick={onClose}>Abbrechen</button>
        </header>

        {flight?.draft && <p className="hint">Aus dem Kalender: Das sind Planzeiten. Trag die tatsächlichen Blockzeiten ein. Mit dem Speichern bestätigst du den Flug.</p>}

        <div className="grid">
          <Field label="Art">
            <select value={f.kind} onChange={e => set({ kind: e.target.value as Flight['kind'] })}>
              <option value="flight">Flug</option>
              <option value="fstd">Simulator (FSTD)</option>
            </select>
          </Field>
          <Field label="Datum (UTC)">
            <input type="date" value={f.date} onChange={e => set({ date: e.target.value })} />
          </Field>
        </div>

        {f.kind === 'fstd' ? (
          <div className="grid">
            <Field label="Simulatortyp">
              <input value={f.fstdType} onChange={e => set({ fstdType: e.target.value })} />
            </Field>
            <Field label="Dauer (h:mm)">
              <input value={fstdTime} placeholder="0:00" onChange={e => setFstdTime(e.target.value)} />
            </Field>
          </div>
        ) : (
          <>
            <Field label="Flugnummer">
              <input {...code} value={f.flightNumber} onChange={e => set({ flightNumber: e.target.value })} />
            </Field>
            <div className="grid">
              <Field label="Von"><input {...code} value={f.dep} onChange={e => set({ dep: e.target.value })} /></Field>
              <Field label="Off-Block (UTC)">
                <input type="time" value={f.off} onChange={e => set({ off: e.target.value })} />
              </Field>
              <Field label="Nach"><input {...code} value={f.arr} onChange={e => set({ arr: e.target.value })} /></Field>
              <Field label="On-Block (UTC)">
                <input type="time" value={f.on} onChange={e => set({ on: e.target.value })} />
              </Field>
            </div>
            <p className="total">Gesamtzeit <strong>{formatMinutes(block)}</strong></p>

            <h2>Flugzeug</h2>
            <div className="grid">
              <Field label="Kennung">
                <input {...code} list="registrations" value={registration} placeholder="D-EABC"
                  onChange={e => setRegistration(e.target.value)} onBlur={registrationDone} />
              </Field>
              <Field label="Typ (ICAO)">
                <input {...code} value={plane.icaoType} placeholder="A339"
                  onChange={e => setPlane({ ...plane, icaoType: e.target.value })} />
              </Field>
              <Field label="Hersteller">
                <input value={plane.manufacturer} onChange={e => setPlane({ ...plane, manufacturer: e.target.value })} />
              </Field>
              <Field label="Modell">
                <input value={plane.type} onChange={e => setPlane({ ...plane, type: e.target.value })} />
              </Field>
            </div>
            <datalist id="registrations">
              {aircraft.map(a => <option key={a.id} value={a.registration}>{a.icaoType}</option>)}
            </datalist>
            {lookupText && <p className="hint" role="status">{lookupText}</p>}

            <h2>Zeiten</h2>
            <div className="grid">
              <Field label="Betriebsart">
                <select value={f.operation} onChange={e => set({ operation: e.target.value as Operation })}>
                  <option value="SP_SE">Single-Pilot, einmotorig</option>
                  <option value="SP_ME">Single-Pilot, mehrmotorig</option>
                  <option value="MP">Multi-Pilot</option>
                </select>
              </Field>
              <Field label="Funktion">
                <select value={role} onChange={e => changeRole(e.target.value as Role | '')}>
                  <option value="">Bitte wählen</option>
                  {roles.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
              </Field>
              <Field label="Name des PIC">
                <input value={f.picName} onChange={e => set({ picName: e.target.value })} />
              </Field>
              {durations.map(([key, label]) => (
                <div className="field" key={key}>
                  <label htmlFor={key}>{label}</label>
                  <div className="row">
                    <input id={key} value={text[key]} placeholder="0:00"
                      onChange={e => setManual({ ...manual, [key]: e.target.value })} />
                    {key === 'night'
                      ? <button type="button" disabled={night === null}
                          onClick={() => setManual({ ...manual, night: undefined })}>Berechnen</button>
                      : <button type="button" disabled={!block} aria-label={`${label}: Gesamtzeit übernehmen`}
                          onClick={() => setManual({ ...manual, [key]: formatMinutes(block) })}>Gesamt</button>}
                  </div>
                </div>
              ))}
              <Field label="Landungen Tag">
                <input type="number" min="0" inputMode="numeric" value={f.landingsDay}
                  onChange={e => set({ landingsDay: Math.max(0, Math.trunc(Number(e.target.value))) })} />
              </Field>
              <Field label="Landungen Nacht">
                <input type="number" min="0" inputMode="numeric" value={f.landingsNight}
                  onChange={e => set({ landingsNight: Math.max(0, Math.trunc(Number(e.target.value))) })} />
              </Field>
            </div>
            <Field label="Crew">
              <textarea rows={4} value={f.crew ?? ''} onChange={e => set({ crew: e.target.value })} />
            </Field>
            {block > 0 && airports && night === null &&
              <p className="hint">Nachtzeit nicht berechnet: Datum oder Flugplatz-Code (ICAO oder IATA) fehlt oder ist unbekannt.</p>}
          </>
        )}

        <Field label="Bemerkungen">
          <textarea rows={3} value={f.remarks} onChange={e => set({ remarks: e.target.value })} />
        </Field>

        {errors.length > 0 && <ul className="errors" role="alert">{errors.map(e => <li key={e}>{e}</li>)}</ul>}
        <button className="primary wide">Speichern</button>
        {flight && <button type="button" className="danger wide" onClick={remove}>Löschen</button>}
      </form>
    </main>
  )
}
