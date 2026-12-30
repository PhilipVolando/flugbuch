import { useState, type ChangeEvent } from 'react'
import { importCalendar } from './calendar'
import { syncSoon } from './sync'

export function CalendarFile() {
  const [message, setMessage] = useState('')

  async function importFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const { found, saved } = await importCalendar(await file.text())
      syncSoon()
      setMessage(`Flights and duties in calendar: ${found}. New or changed: ${saved}.`)
    } catch (err) {
      setMessage((err as Error).message)
    }
  }

  return (
    <section className="card">
      <h2>Calendar file</h2>
      <label className="button wide">
        Import calendar (.ics)
        <input type="file" accept=".ics,text/calendar" onChange={importFile} />
      </label>
      {message && <p role="status">{message}</p>}
    </section>
  )
}
