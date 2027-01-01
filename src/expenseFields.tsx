import { useState } from 'react'
import { saveExpense } from './db'
import { inputMoney, toCents, type Expense } from './expenses'
import { showDate } from './model'
import { syncSoon } from './sync'

/* Was mehrere Seiten der Kosten brauchen. */

export async function store(e: Expense) {
  await saveExpense(e)
  syncSoon()
}

export function Money({ label, value, known, onChange }: { label: string; value: number; known?: boolean; onChange: (cents: number, known: boolean) => void }) {
  const [text, setText] = useState(known && !value ? '0.00' : inputMoney(value))
  return (
    <label className="field"><span>{label}</span>
      <input inputMode="decimal" value={text} placeholder="0.00" onChange={e => {
        const cents = toCents(e.target.value)
        e.target.setCustomValidity(cents === null ? 'Please enter an amount such as 59.93.' : '')
        setText(e.target.value)
        if (cents !== null) onChange(cents, e.target.value.trim() !== '')
      }} />
    </label>
  )
}

export function Segments<T extends string>({ label, value, options, onChange }: { label: string; value?: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void }) {
  return (
    <div className="choice" role="group" aria-label={label}>
      <small>{label}</small>
      <div className="segments">
        {options.map(([key, text]) => <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}>{text}</button>)}
      </div>
    </div>
  )
}

export const period = (a: string, b: string) => a === b ? showDate(a) : `${showDate(a)} – ${showDate(b)}`
export const nameOf = <T extends string>(list: readonly (readonly [T, string])[], key: T) => list.find(([k]) => k === key)![1]
