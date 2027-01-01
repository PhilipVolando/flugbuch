import { useEffect, useState, type FormEvent } from 'react'
import type { Item } from './autoExpenses'
import { DateInput } from './DateInput'
import { Money, Segments, nameOf, period, store } from './expenseFields'
import { categories, showMoney, type Category, type Cost } from './expenses'
import { costOf, enter, entered, isTripUse, readReceiptText, suggest, taxiFits, tripUses, type Places, type Receipt, type TripUse } from './receipts'

interface Props { items: Item[]; costs: Cost[]; places: Places; today: string }
type State = { file: File; receipt?: Receipt; error?: string }

/** Liest Rechnungen nacheinander und schlägt vor, wohin sie gehören. Gespeichert wird nur, was bestätigt ist, die Datei selbst nie. */
export function ReceiptsView({ files, onClose, ...props }: Props & { files: File[]; onClose: () => void }) {
  const [list, setList] = useState<State[]>(files.map(file => ({ file })))
  useEffect(() => {
    let stopped = false
    async function read() {
      const { receiptText, closeReader } = await import('./readReceipt')
      for (const [i, file] of files.entries()) {
        if (stopped) break
        const result = await receiptText(file).then(text => ({ receipt: readReceiptText(text) }), (e: Error) => ({ error: e.message || 'This file cannot be read.' }))
        if (!stopped) setList(old => old.map((s, n) => n === i ? { ...s, ...result } : s))
      }
      await closeReader()
    }
    void read()
    return () => { stopped = true }
  }, [files])
  return (
    <>
      <header><h1>{files.length === 1 ? 'Receipt' : `${files.length} receipts`}</h1></header>
      <p className="hint">Read on this device only. The file is not stored in the app, so keep the original for the tax office.</p>
      <ul className="needs">
        {list.map(({ file, receipt, error }, i) => (
          <li key={i} className="card">
            <small>{file.name}</small>
            {receipt || error ? <ReceiptForm receipt={receipt ?? readReceiptText('')} error={error} {...props} /> : <p role="status">Reading … The first photo takes a little longer.</p>}
          </li>
        ))}
      </ul>
      <button type="button" className="wide" onClick={onClose}>Done</button>
    </>
  )
}

function ReceiptForm({ receipt, error, items, costs, places, today }: Props & { receipt: Receipt; error?: string }) {
  const [found] = useState(() => suggest(receipt, items, places))
  const first = found[0]
  const category = categories.find(([key]) => key === receipt.kind)?.[0]
  const [use, setUse] = useState<TripUse | Category | ''>(first?.use ?? category ?? (receipt.kind === 'hotel' ? 'hotel' : ''))
  const [id, setId] = useState(first?.item.raw.id ?? '')
  const [amount, setAmount] = useState(receipt.amount ?? 0)
  const [date, setDate] = useState(receipt.dates.filter(d => d <= today).at(-1) ?? today)
  const [note, setNote] = useState('')
  const [edit, setEdit] = useState(!first && !category)
  const [how, setHow] = useState<'add' | 'replace'>()
  const [result, setResult] = useState('')

  if (result) return <p role="status">{result}</p>
  const forTrip = use !== '' && isTripUse(use)
  const forCost = use !== '' && !isTripUse(use)
  const item = items.find(i => i.raw.id === id)
  const old = forTrip && item ? entered(item.raw, use) : 0
  // Ein zweites Ticket ersetzt meist das erste, eine zweite Hotelrechnung kommt dazu. Derselbe Betrag ist meist dieselbe Rechnung.
  const mode = how ?? (old === amount || use === 'there' || use === 'back' || use === 'both' ? 'replace' : 'add')
  const same = forCost && costs.some(c => c.category === use && c.date === date && c.amount === amount)
  const fits = !forTrip || !item || taxiFits(item.raw, use)
  const label = use === '' ? '' : isTripUse(use) ? nameOf(tripUses, use) : nameOf(categories, use)
  const ready = use !== '' && amount > 0 && fits && (forTrip ? !!item : !!date)
  const others = items.filter(i => i.raw.state !== 'skip' && !found.some(s => s.item.raw.id === i.raw.id))
  const option = (i: Item) => <option key={i.raw.id} value={i.raw.id}>{period(i.raw.from, i.raw.to)} · {i.raw.title}</option>

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!ready) return
    if (isTripUse(use)) await store(enter(item!.raw, use, mode === 'add' ? old + amount : amount))
    else await store(costOf(use, date, amount, note.trim()))
    setResult(`Saved: ${showMoney(amount)} · ${label}${forTrip ? ` · ${item!.raw.title}` : ''}`)
  }
  return (
    <form onSubmit={submit}>
      {error && <p className="hint bad">{error} You can enter it yourself.</p>}
      {!edit && <><strong>{label}</strong><small>{forTrip && item ? `${item.raw.title} · ${period(item.raw.from, item.raw.to)}` : period(date, date)}</small></>}
      <div className="grid">
        <Money label="Amount (€)" value={receipt.amount ?? 0} onChange={setAmount} />
        {edit && <>
          <label className="field"><span>What for</span>
            <select required value={use} onChange={e => { setUse(e.target.value as TripUse | Category); setHow(undefined) }}>
              <option value="" disabled>Please choose</option>
              <optgroup label="Part of a trip">{tripUses.map(([key, text]) => <option key={key} value={key}>{text}</option>)}</optgroup>
              <optgroup label="Other costs">{categories.map(([key, text]) => <option key={key} value={key}>{text}</option>)}</optgroup>
            </select>
          </label>
          {forTrip && <label className="field trip"><span>Trip</span>
            <select required value={id} onChange={e => { setId(e.target.value); setHow(undefined) }}>
              <option value="" disabled>Please choose</option>
              {found.length > 0 && <optgroup label="Suggested">{found.map(s => option(s.item))}</optgroup>}
              <optgroup label="All trips">{others.map(option)}</optgroup>
            </select>
          </label>}
          {forCost && <>
            <DateInput label="Paid on" value={date} onChange={setDate} />
            <label className="field"><span>Note</span><input value={note} onChange={e => setNote(e.target.value)} /></label>
          </>}
        </>}
      </div>
      {receipt.foreign && <p className="hint bad">This receipt is not in euros. Enter the amount from your card statement.</p>}
      {!receipt.amount && !receipt.foreign && !error && <p className="hint bad">No total found. Please enter it.</p>}
      {old > 0 && <>
        <p className={old === amount ? 'hint bad' : 'hint'}>{old === amount ? 'This amount is already entered here. Is it the same receipt?' : `Already entered here: ${showMoney(old)}.`}</p>
        <Segments label="This receipt" value={mode} options={[['add', 'Add to it'], ['replace', 'Replace it']]} onChange={setHow} />
      </>}
      {same && <p className="hint bad">A cost with this date and amount is already entered.</p>}
      {!fits && <p className="hint bad">This way already has a train ticket. {item!.raw.purpose === 'base' ? 'A taxi to the station does not count on the way to your home base.' : 'Choose “Other trip cost” instead.'}</p>}
      {fits && forTrip && item?.raw.purpose === 'base' && (use === 'taxiThere' || use === 'taxiBack') && <p className="hint">On the way to your home base only the distance counts, not the bill.</p>}
      <div className="answers">
        <button className="primary" disabled={!ready}>Save</button>
        {!edit && <button type="button" onClick={() => setEdit(true)}>Change</button>}
        <button type="button" onClick={() => setResult('Not saved.')}>Skip</button>
      </div>
    </form>
  )
}
