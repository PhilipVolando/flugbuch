import { useState, type ChangeEvent } from 'react'
import { previewImport, saveImport, type Preview } from './importLogbook'
import { formatMinutes, showDate, totals } from './model'
import { syncSoon } from './sync'

const Notes = ({ title, lines }: { title: string; lines: string[] }) => lines.length > 0 &&
  <details><summary>{title}: {lines.length}</summary><ul>{lines.map(l => <li key={l}>{l}</li>)}</ul></details>

/** Übernimmt ein bestehendes Flugbuch. Gespeichert wird erst nach der Vorschau. */
export function ImportLogbook() {
  const [preview, setPreview] = useState<Preview | null>(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  async function choose(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setPreview(null)
    setMessage('Reading file …')
    try {
      setPreview(await previewImport(new Uint8Array(await file.arrayBuffer())))
      setMessage('')
    } catch (err) {
      setMessage((err as Error).message)
    }
  }

  async function save() {
    if (!preview) return
    setBusy(true)
    try {
      const count = await saveImport(preview)
      setMessage([count || !preview.additions.length ? `Entries imported: ${count}.` : '',
        preview.additions.length ? `Take-offs added to ${preview.additions.length} flights.` : ''].filter(Boolean).join(' '))
      setPreview(null)
      syncSoon()
    } catch {
      setMessage('The import failed. Nothing was saved. Please choose the file again.')
      setPreview(null)
    } finally {
      setBusy(false)
    }
  }

  const sum = preview && totals(preview.flights)
  const dates = preview?.flights.map(f => f.date).sort() ?? []
  return (
    <>
      <p>Import flights from PilotLog (JSON or ZIP), Excel (.xlsx) or CSV. Times must be in UTC.</p>
      <label className="button wide">
        Choose logbook file
        <input type="file" accept=".json,.zip,.xlsx,.csv,.txt,application/json,application/zip,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={choose} />
      </label>
      {preview && sum && <section aria-label="Import preview">
        <p>
          Found: {preview.found}. New: <strong>{preview.flights.length}</strong>. Already in your logbook: {preview.existing}
          {preview.drafts > 0 && ` (${preview.drafts} of them are calendar flights you have not confirmed yet)`}.
        </p>
        {preview.flights.length > 0 && <p>
          {showDate(dates[0])} to {showDate(dates.at(-1)!)}. Total {formatMinutes(sum.total)}, PIC {formatMinutes(sum.pic)},
          co-pilot {formatMinutes(sum.copilot)}, PICUS {formatMinutes(sum.picus)}, dual {formatMinutes(sum.dual)}, night {formatMinutes(sum.night)},
          IFR {formatMinutes(sum.ifr)}, simulator {formatMinutes(sum.fstd)}, take-offs {sum.takeoffs}, landings {sum.landings}.
        </p>}
        {preview.additions.length > 0 && <p>
          Take-offs and PF/PM are missing in {preview.additions.length} flights already in your logbook. They are added from this file, everything else stays as it is.
        </p>}
        {preview.unread && preview.unread.length > 0 && <p>
          Columns not recognised, their values are not imported: <strong>{preview.unread.join(', ')}</strong>.
        </p>}
        <Notes title="Not imported" lines={preview.skipped} />
        <Notes title="Please check" lines={preview.warnings} />
        {preview.flights.length + preview.additions.length > 0 && <button className="primary wide" disabled={busy} onClick={save}>
          {preview.flights.length > 0 ? `Import ${preview.flights.length} entries` : `Add take-offs to ${preview.additions.length} flights`}
        </button>}
        <button className="wide" disabled={busy} onClick={() => setPreview(null)}>Cancel</button>
      </section>}
      {message && <p role="status">{message}</p>}
    </>
  )
}
