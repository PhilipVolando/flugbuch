import { useEffect, useRef, useState } from 'react'
import { localToday } from './expiry'
import { showDate } from './model'
import { Icon } from './ui'

const iso = (d: Date) => d.toISOString().slice(0, 10)
const at = (year: number, month: number, day: number) => new Date(Date.UTC(year, month, day))

/** Datum mit eigenem Kalender. Das Feld des Browsers richtet sich nach dem Gerät und zeigt sonst Monat/Tag/Jahr. */
export function DateInput({ label, value, near, disabled, onChange }: {
  label: string; value: string; near?: string; disabled?: boolean; onChange: (value: string) => void
}) {
  const [shown, setShown] = useState<Date>() // Monat im geöffneten Kalender
  const box = useRef<HTMLDivElement>(null)
  const popup = useRef<HTMLDivElement>(null)
  const open = Boolean(shown)
  const today = localToday()

  useEffect(() => {
    if (!open) return
    popup.current?.scrollIntoView({ block: 'nearest' })
    const outside = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setShown(undefined) }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])

  function toggle() {
    const start = new Date(`${value || near || today}T00:00Z`)
    setShown(open ? undefined : at(start.getUTCFullYear(), start.getUTCMonth(), 1))
  }
  function pick(day: string) {
    onChange(day)
    setShown(undefined)
    box.current?.querySelector('button')?.focus()
  }
  const year = shown?.getUTCFullYear() ?? 0, month = shown?.getUTCMonth() ?? 0
  const before = shown ? (shown.getUTCDay() + 6) % 7 : 0 // Die Woche beginnt am Montag
  const days = shown ? at(year, month + 1, 0).getUTCDate() : 0
  const step = (months: number, text: string, icon: 'back' | 'next') => (
    <button type="button" aria-label={text} onClick={() => setShown(at(year, month + months, 1))}><Icon name={icon} /></button>
  )

  return (
    <div className="date" ref={box} onKeyDown={e => { if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); setShown(undefined) } }}>
      <button type="button" className="value" disabled={disabled} aria-expanded={open}
        aria-label={`${label}: ${value ? showDate(value) : 'not set'}`} onClick={toggle}>
        {value ? showDate(value) : 'Select'}<Icon name="calendar" />
      </button>
      {shown && <div className="calendar" ref={popup} role="group" aria-label={label}>
        <header>
          {step(-1, 'Previous month', 'back')}
          <strong aria-live="polite">{showDate(iso(shown).slice(0, 7))}</strong>
          {step(1, 'Next month', 'next')}
        </header>
        <div className="days">
          {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(d => <small key={d}>{d}</small>)}
          {Array.from({ length: days }, (_, i) => {
            const day = iso(at(year, month, i + 1))
            return <button key={day} type="button" aria-label={showDate(day)} aria-pressed={day === value}
              aria-current={day === today ? 'date' : undefined}
              style={i ? undefined : { gridColumnStart: before + 1 }} onClick={() => pick(day)}>{i + 1}</button>
          })}
        </div>
        <button type="button" className="link" onClick={() => pick(today)}>Today</button>
      </div>}
    </div>
  )
}
