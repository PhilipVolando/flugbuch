import { useState, type FormEvent } from 'react'
import { deleteExpiry, saveExpiry } from './db'
import { byExpiry, defaultRemind, expiryKinds, expiryStatus, localToday, remaining } from './expiry'
import { showDate, type Expiry } from './model'
import { syncSoon } from './sync'

const kindLabel = (e: Expiry) => expiryKinds.find(([key]) => key === e.kind)?.[1] ?? 'Other'
const newExpiry = (): Expiry =>
  ({ id: crypto.randomUUID(), updatedAt: '', kind: 'medical', name: '', expires: '', remind: defaultRemind })

function ExpiryForm({ expiry, isNew, onClose }: { expiry: Expiry; isNew: boolean; onClose: () => void }) {
  const [e, setE] = useState(expiry)
  const [forever, setForever] = useState(!isNew && !expiry.expires)

  async function submit(event: FormEvent) {
    event.preventDefault()
    await saveExpiry({ ...e, name: e.name.trim(), expires: forever ? '' : e.expires })
    syncSoon()
    onClose()
  }
  async function remove() {
    if (!confirm('Delete this expiry date?')) return
    await deleteExpiry(e.id)
    syncSoon()
    onClose()
  }
  return (
    <form className="card" onSubmit={submit}>
      <h2>{isNew ? 'New expiry date' : 'Edit expiry date'}</h2>
      <div className="grid">
        <label className="field"><span>Kind</span>
          <select value={e.kind} onChange={x => setE({ ...e, kind: x.target.value as Expiry['kind'] })}>
            {expiryKinds.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <label className="field"><span>Name</span>
          <input required value={e.name} placeholder={{ medical: 'Class 1', rating: 'A330', language: 'English, level 5', other: 'Passport' }[e.kind]}
            onChange={x => setE({ ...e, name: x.target.value })} />
        </label>
        {!forever && <>
          <label className="field"><span>Valid until</span>
            <input type="date" required value={e.expires} onChange={x => setE({ ...e, expires: x.target.value })} />
          </label>
          <label className="field"><span>Remind me (days before)</span>
            <input type="number" min="0" required inputMode="numeric" value={e.remind}
              onChange={x => setE({ ...e, remind: Math.max(0, Math.trunc(Number(x.target.value))) })} />
          </label>
        </>}
      </div>
      <div className="checks">
        <label><input type="checkbox" checked={forever} onChange={x => setForever(x.target.checked)} />No expiry</label>
      </div>
      <button className="primary wide">Save</button>
      <button type="button" className="wide" onClick={onClose}>Cancel</button>
      {!isNew && <button type="button" className="danger wide" onClick={remove}>Delete</button>}
    </form>
  )
}

export function ExpiryView({ expiries }: { expiries: Expiry[] }) {
  const [editing, setEditing] = useState<string | null>(null)
  const today = localToday()
  return (
    <>
      <header>
        <h1>Expiry dates</h1>
        {editing !== 'new' && <button className="primary" onClick={() => setEditing('new')}>Add</button>}
      </header>
      {editing === 'new' && <section><ExpiryForm expiry={newExpiry()} isNew onClose={() => setEditing(null)} /></section>}
      {expiries.length === 0 && editing !== 'new' &&
        <p className="hint">Add your medical, ratings and language proficiency. The app reminds you when you open it.</p>}
      <ul className="list expiries">
        {[...expiries].sort(byExpiry).map(e => {
          const status = expiryStatus(e, today)
          return (
            <li key={e.id}>
              {editing === e.id
                ? <ExpiryForm expiry={e} isNew={false} onClose={() => setEditing(null)} />
                : <button onClick={() => setEditing(e.id)}>
                    <span>
                      <strong>{e.name}</strong>
                      <small>{kindLabel(e)} · {e.expires ? `valid until ${showDate(e.expires)}` : 'no expiry'}</small>
                    </span>
                    {e.expires && <span className={status === 'valid' ? 'time' : 'tag'}>{remaining(e.expires, today)}</span>}
                  </button>}
            </li>
          )
        })}
      </ul>
    </>
  )
}

/** Hinweis über der Flugliste, sobald etwas abgelaufen ist oder bald abläuft. */
export function ExpiryNotice({ expiries, onOpen }: { expiries: Expiry[]; onOpen: () => void }) {
  const today = localToday()
  const due = expiries.filter(e => expiryStatus(e, today) !== 'valid').sort(byExpiry)
  if (!due.length) return null
  return (
    <button className="card notice" onClick={onOpen}>
      {due.map(e => <span key={e.id}><strong>{e.name}</strong><span className="bad">{remaining(e.expires, today)}</span></span>)}
    </button>
  )
}
