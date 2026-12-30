import { useState } from 'react'
import { db } from './db'
import { localToday } from './expiry'
import { logbookPdf } from './exportPdf'
import { saveFile } from './saveFile'

export function ExportLogbook({ ownName }: { ownName: string }) {
  const [message, setMessage] = useState('')

  async function run() {
    setMessage('')
    try {
      const today = localToday()
      const pdf = logbookPdf(await db.flights.toArray(), await db.aircraft.toArray(), ownName.trim(), today, await db.signatures.toArray())
      await saveFile(new File([pdf], `logbook-${today}.pdf`, { type: 'application/pdf' }))
    } catch (e) {
      setMessage((e as Error).message)
    }
  }
  return (
    <>
      <p>All confirmed flights and simulator sessions in the EASA layout (AMC1 FCL.050), with page totals, ready to print and sign.</p>
      {!ownName.trim() && <p className="hint">Enter your name under More &gt; Defaults first, so that it appears on the cover.</p>}
      <button className="primary wide" onClick={run}>Export PDF</button>
      {message && <p role="status">{message}</p>}
    </>
  )
}
