import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { HistoryDay, LimitStatus } from './limits'
import { formatMinutes, showDate } from './model'
import { Segments } from './ui'

const height = 240
const edge = { left: 38, right: 10, top: 22, bottom: 24 }
const ranges = [['3', '3 months'], ['12', '12 months'], ['all', 'All']] as const
type Range = (typeof ranges)[number][0]

function monthsBefore(date: string, months: number) {
  const [year, month, day] = date.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1 - months, day)).toISOString().slice(0, 10)
}

/** Runde Schrittweite in Stunden für höchstens fünf Hilfslinien. */
const gridStep = (hours: number) => [10, 20, 25, 50, 100, 200, 250, 500].find(s => hours / s <= 5) ?? 1000

function Chart({ days, limit, today, name }: { days: HistoryDay[]; limit: number; today: string; name: string }) {
  const [width, setWidth] = useState(0)
  const [picked, setPicked] = useState<number | null>(null)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const observer = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    observer.observe(box.current!)
    return () => observer.disconnect()
  }, [])
  useEffect(() => setPicked(null), [days])

  const nowIndex = days.filter(d => !d.planned).length - 1
  const index = picked ?? nowIndex
  const day = days[index]
  // Ein Tag mit bestätigtem und geplantem Wert (heute) steht zweimal in der Liste, aber an derselben Stelle der Achse.
  const slot = (i: number) => i > nowIndex ? i - 1 : i
  const top = Math.max(limit, ...days.map(d => d.minutes)) * 1.05
  const x = (i: number) => edge.left + (slot(i) / Math.max(1, days.length - 2)) * (width - edge.left - edge.right)
  const y = (minutes: number) => height - edge.bottom - (minutes / top) * (height - edge.top - edge.bottom)
  const path = (from: number, to: number) => {
    let d = ''
    for (let i = from; i < to; i++) d += `${d ? 'L' : 'M'}${x(i).toFixed(1)} ${y(days[i].minutes).toFixed(1)}`
    return d
  }

  const step = gridStep(top / 60)
  const grid: number[] = []
  for (let h = 0; h * 60 <= top; h += step) grid.push(h)
  const monthStarts = days.flatMap((d, i) => d.date.endsWith('-01') && i !== nowIndex + 1 ? [i] : [])
  const every = Math.ceil(monthStarts.length / Math.max(2, Math.floor(width / 80)))
  const ticks = monthStarts.filter((_, n) => n % every === 0).filter(i => x(i) < width - 30)

  const pick = (e: PointerEvent) => {
    const at = e.clientX - box.current!.getBoundingClientRect().left
    const i = Math.round((at - edge.left) / Math.max(1, width - edge.left - edge.right) * (days.length - 2))
    const s = Math.min(days.length - 2, Math.max(0, i))
    setPicked(s > nowIndex ? s + 1 : s)
  }
  const key = (e: KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (!by) return
    e.preventDefault()
    setPicked(Math.min(days.length - 1, Math.max(0, index + by)))
  }
  const over = day.minutes - limit
  const value = `${formatMinutes(day.minutes)} of ${formatMinutes(limit)}`

  return (
    <>
      <p className="readout">
        <small>{showDate(day.date)}{day.date === today && ' (today)'}{day.planned && ', including planned'}</small>
        <span><strong>{formatMinutes(day.minutes)}</strong> of {formatMinutes(limit)}</span>
        <small className={over > 0 ? 'bad' : undefined}>{over > 0 ? `${formatMinutes(over)} above the limit` : `${formatMinutes(-over)} remaining`}</small>
      </p>
      <div className="chart" ref={box} tabIndex={0} role="slider" aria-label={`${name}, history by day`}
        aria-valuemin={0} aria-valuemax={days.length - 1} aria-valuenow={index} aria-valuetext={`${showDate(day.date)}: ${value}`}
        onPointerDown={pick} onPointerMove={pick} onKeyDown={key}
        onPointerLeave={e => { if (e.pointerType === 'mouse') setPicked(null) }}>
        {width > 0 && <svg width={width} height={height} aria-hidden="true">
          {grid.map(h => (
            <g key={h}>
              <line className="gridline" x1={edge.left} x2={width - edge.right} y1={y(h * 60)} y2={y(h * 60)} />
              <text x={edge.left - 6} y={y(h * 60) + 4} textAnchor="end">{h} h</text>
            </g>
          ))}
          {ticks.map(i => <text key={i} x={x(i)} y={height - 6} textAnchor="middle">{showDate(days[i].date.slice(0, 7))}</text>)}
          <path className="fill" d={`${path(0, nowIndex + 1)}L${x(nowIndex)} ${y(0)}L${x(0)} ${y(0)}Z`} />
          <path className="series" d={path(0, nowIndex + 1)} />
          <path className="series future" d={path(nowIndex + 1, days.length)} />
          <line className="limit-line" x1={edge.left} x2={width - edge.right} y1={y(limit)} y2={y(limit)} />
          <text className="limit-label" x={width - edge.right} y={y(limit) - 6} textAnchor="end">Limit {formatMinutes(limit)}</text>
          <line className="cursor" x1={x(index)} x2={x(index)} y1={Math.min(y(limit), y(day.minutes))} y2={y(0)} />
          <circle cx={x(index)} cy={y(day.minutes)} r={5} />
        </svg>}
      </div>
    </>
  )
}

/** Verlauf einer Grenze: Wert je Tag im Vergleich zum Höchstwert. */
export function LimitHistory({ status, today, note, onClose }: {
  status: LimitStatus
  today: string
  note?: string
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [range, setRange] = useState<Range>('12')
  useEffect(() => { dialog.current?.showModal() }, [])
  const all = useMemo(() => status.history(), [status])
  const days = useMemo(() => {
    const from = range === 'all' ? '' : monthsBefore(today, Number(range))
    return all.filter(d => d.date >= from)
  }, [all, range, today])
  const past = days.filter(d => !d.planned)
  const peak = past.reduce((a, d) => d.minutes > a.minutes ? d : a, past[0])
  return (
    <dialog ref={dialog} className="sheet wide-sheet" aria-labelledby="history-title" onClose={onClose}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div>
        <header><h2 id="history-title">{status.name}</h2><button onClick={onClose}>Close</button></header>
        <Segments label="Period" value={range} onChange={setRange} items={[...ranges]} />
        <Chart days={days} limit={status.limit} today={today} name={status.name} />
        {peak.minutes > 0 && <p className={peak.minutes > status.limit ? 'errors' : 'hint'}>
          Highest value so far in this period: {formatMinutes(peak.minutes)} on {showDate(peak.date)}.
        </p>}
        {days.some(d => d.planned && d.date > today) && <p className="hint">Dashed line: including planned flights and duties.</p>}
        {note && <p className="hint">{note}</p>}
      </div>
    </dialog>
  )
}
