import { useState, type ChangeEvent } from 'react'
import { db } from './db'
import { ExportLogbook } from './ExportLogbook'
import { ImportLogbook } from './ImportLogbook'
import { saveFile } from './saveFile'
import { syncSoon } from './sync'
import type { Defaults } from './model'
import { createFullBackup, mergeBackup, mergeExpenses, mergeSignatures, mergeTracks, parseBackup } from './backup'

export function BackupView({ defaults }: { defaults: Defaults }) {
  const [message, setMessage] = useState('')

  async function save() {
    const backup = await createFullBackup()
    const name = `logbook-backup-${backup.createdAt.slice(0, 10)}.json`
    const file = new File([JSON.stringify(backup, null, 2)], name, { type: 'application/json' })
    try {
      await saveFile(file)
    } catch (e) {
      setMessage((e as Error).message)
    }
  }

  async function restore(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const backup = parseBackup(await file.text())
      let count = await mergeBackup(backup)
      const signed = await mergeSignatures(backup.signatures ?? [])
      if (signed) await db.connection.update('github', { signatureSha: '' })
      count += signed
      const expenses = await mergeExpenses(backup.expenses ?? [])
      if (expenses) await db.connection.update('github', { expensesSha: '' })
      count += expenses
      const tracks = await mergeTracks(backup.tracks ?? [])
      if (tracks) await db.connection.update('github', { trackSha: '' })
      count += tracks
      syncSoon()
      setMessage(`Backup imported. Entries changed: ${count}.`)
    } catch (err) {
      setMessage((err as Error).message)
    }
  }

  return (
    <>
      <header><h1>Import and export</h1></header>
      <section className="card">
        <h2>Import logbook</h2>
        <ImportLogbook />
      </section>
      <section className="card">
        <h2>Export logbook</h2>
        <ExportLogbook defaults={defaults} />
      </section>
      <section className="card">
        <h2>Backup file</h2>
        <p>Without sync, your entries exist only on this device. In that case, save a backup regularly.</p>
        <button className="primary wide" onClick={save}>Save backup</button>
        <label className="button wide">
          Import backup
          <input type="file" accept="application/json,.json" onChange={restore} />
        </label>
        <p className="hint">Importing keeps existing entries. If an entry exists twice, the newer version is used.</p>
        {message && <p role="status">{message}</p>}
      </section>
    </>
  )
}
