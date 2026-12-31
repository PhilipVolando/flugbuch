import { useState, type ChangeEvent } from 'react'
import { importCalendar } from './calendar'
import { importRoster } from './roster'
import { syncSoon } from './sync'

export function CalendarFile() {
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  async function importFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true)
    setMessage('')
    try {
      if (await file.slice(0, 5).text() === '%PDF-') setMessage(await importRoster(file))
      else {
        const { found, saved } = await importCalendar(await file.text())
        setMessage(`Flights and duties in calendar: ${found}. New or changed: ${saved}.`)
      }
      syncSoon()
    } catch (err) {
      setMessage((err as Error).message)
    }
    setBusy(false)
  }

  return (
    <section className="card">
      <h2>Roster or calendar file</h2>
      <p>Reads a file once. Import it again when your roster changes. The calendar link above updates by itself.</p>
      <label className="button wide">
        {busy ? 'Reading …' : 'Import roster (.pdf) or calendar (.ics)'}
        <input type="file" accept=".pdf,application/pdf,.ics,text/calendar" disabled={busy} onChange={importFile} />
      </label>
      {message && <div role="status">{message.split('\n').map(line => <p key={line}>{line}</p>)}</div>}
    </section>
  )
}
