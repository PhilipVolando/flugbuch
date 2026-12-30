import { useState, type ChangeEvent } from 'react'
import { ImportLogbook } from './ImportLogbook'
import { syncSoon } from './sync'
import { createBackup, mergeBackup, parseBackup } from './backup'

export function BackupView() {
  const [message, setMessage] = useState('')

  async function save() {
    const backup = await createBackup()
    const name = `logbook-backup-${backup.createdAt.slice(0, 10)}.json`
    const file = new File([JSON.stringify(backup, null, 2)], name, { type: 'application/json' })
    // Auf dem iPhone öffnet das Teilen-Menü „In Dateien sichern“, am Computer wird heruntergeladen.
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] })
      } catch (e) {
        if ((e as Error).name !== 'AbortError') setMessage('The backup could not be shared.')
      }
      return
    }
    const url = URL.createObjectURL(file)
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }

  async function restore(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const count = await mergeBackup(parseBackup(await file.text()))
      syncSoon()
      setMessage(`Backup imported. Entries changed: ${count}.`)
    } catch (err) {
      setMessage((err as Error).message)
    }
  }

  return (
    <>
      <header><h1>Import and backup</h1></header>
      <section className="card">
        <h2>Import logbook</h2>
        <ImportLogbook />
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
