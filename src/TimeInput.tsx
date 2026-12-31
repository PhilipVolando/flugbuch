import { useEffect, useState } from 'react'

/** „0955“, „955“ und „9:55“ werden zu „09:55“, alles andere ist keine Uhrzeit. */
export function readTime(text: string) {
  const m = /^(\d{1,2})[:.]?(\d\d)$/.exec(text.trim())
  return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : ''
}

/** Uhrzeit mit 24 Stunden. Das Feld des Browsers richtet sich nach dem Gerät und zeigt sonst AM und PM. */
export function TimeInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [text, setText] = useState(value)
  const [left, setLeft] = useState(false)
  // Übernimmt Werte von außen, ohne die laufende Eingabe umzuschreiben.
  useEffect(() => { if (value) setText(old => readTime(old) === value ? old : value) }, [value])
  const wrong = Boolean(text.trim()) && !readTime(text)

  function change(next: string) {
    // Vier Ziffern sind vollständig, dann erscheint der Doppelpunkt von selbst.
    const full = /^\d{4}$/.test(next) ? readTime(next) || next : next
    setText(full)
    setLeft(false)
    onChange(readTime(full))
  }
  return (
    <input className="clock" inputMode="numeric" autoComplete="off" placeholder="hh:mm" maxLength={5}
      value={text} data-wrong={wrong || undefined} aria-invalid={wrong && left}
      onFocus={e => e.target.select()} onChange={e => change(e.target.value)}
      onBlur={() => { setLeft(true); const time = readTime(text); if (time) { setText(time); onChange(time) } }} />
  )
}
