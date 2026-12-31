import { checkKinds, type Update } from './checks'
import { DateInput } from './DateInput'
import { showDate } from './model'

const reasons = {
  lpc: {
    expiry: 'Passed within the last 3 months, so 12 months from the old expiry date.',
    check: '12 months from the check, to the end of the month.',
    renewal: 'The rating had expired: this is a renewal, 12 months from the check. Additional training may be required first.',
  },
  opc: {
    expiry: 'Passed within the last 3 months, so 6 months from the old expiry date.',
    check: '6 calendar months from the end of the month of the check.',
    renewal: 'The OPC had expired: 6 calendar months from the end of the month of the check.',
  },
}

/** Neue Ablaufdaten nach einem Check, vor dem Speichern änderbar. */
export function CheckUpdates({ updates, onChange }: { updates: Update[]; onChange: (id: string, patch: Partial<Update>) => void }) {
  return (
    <div className="updates">
      <h3>New expiry dates</h3>
      <p className="hint">Suggested from the EASA rules. They are saved together with this entry. Please check them and change them if they are wrong.</p>
      {updates.map(u => (
        <div key={u.check + u.expiry.id} className={u.apply ? undefined : 'off'}>
          <label>
            <input type="checkbox" checked={u.apply} onChange={e => onChange(u.expiry.id, { apply: e.target.checked })} />
            <span><strong>{u.expiry.name}</strong>
              <small>{checkKinds.find(([key]) => key === u.check)![1]} · {u.isNew ? 'new under Expiry dates' : `until now ${showDate(u.expiry.expires)}`}</small></span>
          </label>
          <DateInput label={`${u.expiry.name}: valid until`} disabled={!u.apply} value={u.expires}
            onChange={expires => onChange(u.expiry.id, { expires })} />
          <small>{!u.apply && !u.isNew && u.expires <= u.expiry.expires ? 'Already valid for longer.' : reasons[u.check][u.basis]}</small>
        </div>
      ))}
      <p className="hint">
        Sources: FCL.740, FCL.740.A, FCL.625 and ORO.FC.230. Your operations manual decides how the OPC is counted. Under an EBT programme, other rules apply.
      </p>
    </div>
  )
}
