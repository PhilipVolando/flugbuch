import { useEffect, useRef, useState } from 'react'
import { saveDefaults } from './db'
import { Segments } from './ui'
import { operatorDefaults, operatorKeys, operatorValues, type Defaults, type OperatorValues } from './model'
import { RuleInfo } from './RuleInfo'
import { syncSoon } from './sync'

const labels: Record<keyof OperatorValues, string> = {
  reportBefore: 'Report before off-block (minutes)',
  postFlight: 'Post-flight duty (minutes)',
  travelTime: 'Airport to accommodation, away from home base (minutes)',
  scheduleType: 'Disruptive schedule',
}
const typeNames = { early: 'Early type', late: 'Late type' }

/** Eingaben für die Werte, die der Betreiber festlegt. */
export function OperatorFields({ value, onChange }: { value: Partial<OperatorValues>; onChange: (patch: Partial<OperatorValues>) => void }) {
  return operatorKeys.map(key => (
    <div key={key}>
      {key === 'scheduleType' ? <div className="field"><span>{labels[key]}</span>
        <Segments label={labels[key]} value={value[key] ?? operatorDefaults[key]} onChange={v => onChange({ [key]: v })}
          items={[['early', typeNames.early], ['late', typeNames.late]]} />
      </div> : <label className="field"><span>{labels[key]}</span>
        <input type="number" min="0" max="600" inputMode="numeric" value={value[key] ?? operatorDefaults[key]}
          onChange={e => onChange({ [key]: Math.min(600, Math.max(0, Math.trunc(Number(e.target.value)))) })} />
      </label>}
      {value[key] === undefined && <p className="hint">Standard value, not confirmed.</p>}
    </div>
  ))
}

function OperatorDialog({ defaults, onClose }: { defaults: Defaults; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  const [values, setValues] = useState(operatorValues(defaults))
  async function save() {
    await saveDefaults({ ...defaults, ...values })
    syncSoon()
    onClose()
  }
  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="operator-title" onClose={onClose}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div>
        <h2 id="operator-title" className="with-info">Operator values<RuleInfo rule="operator" /></h2>
        <OperatorFields value={values} onChange={patch => setValues({ ...values, ...patch })} />
        <button type="button" className="primary wide" onClick={save}>Confirm values</button>
        <button type="button" className="wide" onClick={onClose}>Cancel</button>
      </div>
    </dialog>
  )
}

/** Hinweis, solange Standardwerte weder geändert noch bestätigt sind. */
export function OperatorNotice({ defaults }: { defaults: Defaults }) {
  const [open, setOpen] = useState(false)
  const missing = operatorKeys.filter(key => defaults[key] === undefined)
  if (!missing.length && !open) return null
  return (
    <section className="card">
      <h3>Standard values in use</h3>
      <p>EASA leaves these to your operator or its authority. You have not confirmed them yet, so duty and rest may be wrong.</p>
      <ul className="plain">{missing.map(key => <li key={key}>{labels[key].replace(' (minutes)', '')}: {key === 'scheduleType' ? typeNames[operatorDefaults[key]] : `${operatorDefaults[key]} minutes`}</li>)}</ul>
      <button className="wide" onClick={() => setOpen(true)}>Check values</button>
      {open && <OperatorDialog defaults={defaults} onClose={() => setOpen(false)} />}
    </section>
  )
}
