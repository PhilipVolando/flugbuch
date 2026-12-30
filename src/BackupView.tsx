import { useState, type ChangeEvent } from 'react'
import { CalendarLink } from './CalendarLink'
import { SyncSettings } from './SyncSettings'
import { syncSoon } from './sync'
import { createBackup, mergeBackup, parseBackup } from './backup'

export function BackupView() {
  const [message, setMessage] = useState('')

  async function save() {
    const backup = await createBackup()
    const name = `flugbuch-sicherung-${backup.createdAt.slice(0, 10)}.json`
    const file = new File([JSON.stringify(backup, null, 2)], name, { type: 'application/json' })
    // Auf dem iPhone öffnet das Teilen-Menü „In Dateien sichern“, am Computer wird heruntergeladen.
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] })
      } catch (e) {
        if ((e as Error).name !== 'AbortError') setMessage('Die Sicherung konnte nicht geteilt werden.')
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
      setMessage(`Sicherung eingelesen. Geänderte Einträge: ${count}.`)
    } catch (err) {
      setMessage((err as Error).message)
    }
  }

  return (
    <>
      <header><h1>Daten</h1></header>
      <h2>Abgleich zwischen Geräten</h2>
      <SyncSettings />
      <h2>Kalender</h2>
      <CalendarLink />
      <h2>Sicherung als Datei</h2>
      <p>Ohne Abgleich liegen deine Einträge nur auf diesem Gerät. Speichere dann regelmäßig eine Sicherung.</p>
      <button className="primary wide" onClick={save}>Sicherung speichern</button>
      <label className="button wide">
        Sicherung einlesen
        <input type="file" accept="application/json,.json" onChange={restore} />
      </label>
      <p className="hint">Beim Einlesen bleiben vorhandene Einträge erhalten. Gibt es einen Eintrag doppelt, gilt der neuere Stand.</p>
      {message && <p role="status">{message}</p>}
    </>
  )
}
