import { useEffect, useRef } from 'react'
import type { Gap } from './autoExpenses'
import { store } from './expenseFields'
import type { Flight } from './model'

const dayText = (date: string) => new Date(`${date}T00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', timeZone: 'UTC' })

/** Fragt nach dem Weg zwischen zwei Flügen. Den Tag kennt nur der Mensch, er entscheidet über Spesensatz und FDP. */
export function GapSheet({ gap, title, onPosition, onClose }: { gap: Gap; title: string; onPosition: (f: Flight) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="gap-title" onClose={onClose} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div>
        <h2 id="gap-title" tabIndex={-1} autoFocus>{title}</h2>
        <p>Did your employer position you there? If yes, on which day?</p>
        <div className="pick-day">
          {gap.days.map(date => <button key={date} onClick={() => { onClose(); onPosition({ ...gap.leg, date }) }}>{dayText(date)}</button>)}
        </div>
        <button className="wide" onClick={() => { onClose(); void store({ id: gap.id, updatedAt: '', kind: 'gap' }) }}>No, not positioned</button>
        <button className="wide" onClick={onClose}>Later</button>
      </div>
    </dialog>
  )
}
