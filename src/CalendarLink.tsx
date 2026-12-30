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
      setMessage('Link gespeichert. Neue Flüge erscheinen in ein bis drei Minuten als Entwürfe.')
    } catch (err) {
      setError((err as Error).message)
    }
    setBusy(false)
  }

  if (!connected) return <p className="hint">Verbinde zuerst den Abgleich, dann kannst du hier deinen Kalender-Link eintragen.</p>
  return (
    <form onSubmit={submit}>
      <p>Trag deinen Kalender-Link (.ics) auf einem Gerät ein. Er gilt für alle verbundenen Geräte.</p>
      <label className="field"><span>Kalender-Link</span>
        <input type="url" value={url} placeholder="https://…" autoComplete="off" onChange={e => setUrl(e.target.value)} />
      </label>
      {error && <p role="alert" className="errors">{error}</p>}
      {message && <p role="status">{message}</p>}
      <button className="primary wide" disabled={busy || !url}>Link speichern</button>
    </form>
  )
}
