import { useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from './db'
import { saveCalendarUrl } from './sync'

export function CalendarLink() {
  const connected = useLiveQuery(async () => Boolean(await db.connection.get('github')))
  const [url, setUrl] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setMessage('')
    setError('')
    try {
      await saveCalendarUrl(url)
      setUrl('')
      setMessage('Link saved. New flights will appear as drafts in one to three minutes.')
    } catch (err) {
      setError((err as Error).message)
    }
    setBusy(false)
  }

  if (!connected) return <p className="hint">Connect sync first, then you can add your calendar link here.</p>
  return (
    <form onSubmit={submit}>
      <p>Add your calendar link (.ics) on one device. It applies to all connected devices.</p>
      <label className="field"><span>Calendar link</span>
        <input type="url" value={url} placeholder="https://…" autoComplete="off" onChange={e => setUrl(e.target.value)} />
      </label>
      {error && <p role="alert" className="errors">{error}</p>}
      {message && <p role="status">{message}</p>}
      <button className="primary wide" disabled={busy || !url}>Save link</button>
    </form>
  )
}
