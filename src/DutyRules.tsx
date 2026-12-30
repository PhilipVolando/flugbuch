import { useEffect, useRef, useState } from 'react'
import { saveFlight } from './db'
import { rulesOf, type Duty } from './limits'
import type { FtlRules } from './model'
import { RuleInfo } from './RuleInfo'
import { syncSoon } from './sync'
import { Segments } from './ui'

/** Angaben zu einem Flugdienst, die nicht aus Zeiten und Strecke hervorgehen. */
export function DutyRules({ duty, title, onClose }: { duty: Duty; title: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  const old = rulesOf(duty)
  const [extra, setExtra] = useState<'0' | '1' | '2'>(`${duty.extraPilots}`)
  const [facility, setFacility] = useState<'' | '1' | '2' | '3'>(old.facility ? `${old.facility}` : '')
  const [fdp, setFdp] = useState(Boolean(old.extendedFdp))
  const [rest, setRest] = useState(Boolean(old.reducedRest))

  async function save() {
    const ftl: FtlRules = {
      ...(extra !== '0' && { extraPilots: Number(extra) as 1 | 2 }),
      ...(extra !== '0' && facility && { facility: Number(facility) as 1 | 2 | 3 }),
      ...(fdp && { extendedFdp: true }),
      ...(rest && { reducedRest: true }),
    }
    await saveFlight({ ...duty.flights[0], ftl })
    syncSoon()
    onClose()
  }
  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="duty-rules" onClose={onClose}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div>
        <h2 id="duty-rules">{title}</h2>
        <h3 className="with-info">Flight crew<RuleInfo rule="crew" /></h3>
        <Segments label="Flight crew" value={extra} onChange={setExtra} items={[['0', 'Two pilots'], ['1', '+1 pilot'], ['2', '+2 pilots']]} />
        {extra !== '0' && <>
          <h3>Rest facility</h3>
          <Segments label="Rest facility" value={facility} onChange={setFacility} items={[['1', 'Class 1'], ['2', 'Class 2'], ['3', 'Class 3']]} />
          <p className="hint">{{
            '': 'Without a class, the FDP is not extended.', 1: 'Bunk or flat bed in a separate area.',
            2: 'Seat reclining at least 45°, behind a curtain.', 3: 'Seat reclining at least 40°, behind a curtain, no passenger next to it.',
          }[facility]}</p>
        </>}
        <h3 className="with-info">Commander’s discretion<RuleInfo rule="discretion" /></h3>
        <div className="checks one">
          <label><input type="checkbox" checked={fdp} onChange={e => setFdp(e.target.checked)} />FDP extended (up to {extra === '0' ? 2 : 3} hours)</label>
          <label><input type="checkbox" checked={rest} onChange={e => setRest(e.target.checked)} />Rest after this duty reduced (at least 10 hours)</label>
        </div>
        <button type="button" className="primary wide" onClick={save}>Save</button>
        <button type="button" className="wide" onClick={onClose}>Cancel</button>
      </div>
    </dialog>
  )
}
