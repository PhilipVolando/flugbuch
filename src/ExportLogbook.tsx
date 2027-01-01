import { useState } from 'react'
import { db } from './db'
import { localToday } from './expiry'
import { formats, logbookPdf, type FormatKey } from './exportPdf'
import { saveFile } from './saveFile'
import type { Defaults } from './model'

export function ExportLogbook({ defaults }: { defaults: Defaults }) {
  const [message, setMessage] = useState('')
  const [format, setFormat] = useState<FormatKey>('easa')
  const holder = { name: (defaults.ownName ?? '').trim(), licenceNumber: defaults.licenceNumber, address: defaults.address }
  const missing = [!holder.name && 'name', !holder.licenceNumber && 'licence number', !holder.address && 'address'].filter(Boolean)

  async function run() {
    setMessage('')
    try {
      const today = localToday()
      const pdf = logbookPdf(await db.flights.toArray(), await db.aircraft.toArray(), holder, today, await db.signatures.toArray(), format)
      await saveFile(new File([pdf], `logbook-${format}-${today}.pdf`, { type: 'application/pdf' }))
    } catch (e) {
      setMessage((e as Error).message)
    }
  }
  return (
    <>
      <label className="field"><span>Type of logbook</span>
        <select value={format} onChange={e => { setFormat(e.target.value as FormatKey); setMessage('') }}>
          {(Object.keys(formats) as FormatKey[]).map(key => <option key={key} value={key}>{formats[key].label}</option>)}
        </select>
      </label>
      <p>{formats[format].hint}</p>
      {missing.length > 0 && <p className="hint">Missing on the cover: {missing.join(', ')}. You can enter this under More &gt; Defaults.</p>}
      <button className="primary wide" onClick={run}>Export PDF</button>
      {message && <p role="status">{message}</p>}
    </>
  )
}
