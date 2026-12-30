import { useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from './db'
import { connect, sync } from './sync'

export function SyncSettings() {
  const connection = useLiveQuery(async () => (await db.connection.get('github')) ?? null)
  const [repo, setRepo] = useState('')
  const [token, setToken] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setMessage('')
    try {
      await connect(repo.trim(), token.trim())
      setToken('')
      await sync()
    } catch (err) {
      setMessage((err as Error).message)
    }
    setBusy(false)
  }

  async function syncNow() {
    setBusy(true)
    await sync()
    setBusy(false)
  }

  if (connection === undefined) return null
  if (connection)
    return (
      <>
        <p>Verbunden mit {connection.repo}.</p>
        <p role="status" className={connection.error ? 'errors' : 'hint'}>
          {connection.error || (connection.lastSync
            ? `Zuletzt abgeglichen: ${new Date(connection.lastSync).toLocaleString('de-DE')}`
            : 'Noch nicht abgeglichen.')}
        </p>
        <button className="wide" disabled={busy} onClick={syncNow}>Jetzt abgleichen</button>
        <button className="danger wide" onClick={() => db.connection.delete('github')}>Verbindung auf diesem Gerät trennen</button>
      </>
    )
  return (
    <form onSubmit={submit}>
      <p>Verbinde jedes Gerät mit demselben privaten GitHub-Repository.</p>
      <label className="field"><span>Repository</span>
        <input value={repo} placeholder="name/flugbuch-daten" autoCapitalize="none" autoCorrect="off" spellCheck={false}
          onChange={e => setRepo(e.target.value)} />
      </label>
      <label className="field"><span>Schlüssel</span>
        <input type="password" value={token} autoComplete="off" onChange={e => setToken(e.target.value)} />
      </label>
      {message && <p role="alert" className="errors">{message}</p>}
      <button className="primary wide" disabled={busy || !repo || !token}>Verbinden</button>
    </form>
  )
}
