import { useEffect, useMemo, useState } from 'react'
import { clock } from './actualTimes'
import { project, toPath, type Point } from './map'
import { Land, loadLand } from './MapView'
import type { Track } from './model'
import { frame, trackLine, type Frame } from './track'

interface Details { rivers: number[][]; lakes: number[][]; borders: number[][]; cities: [name: string, lon: number, lat: number, rank: number][] }

let details: Promise<Details> | undefined
/** Flüsse, Seen, Grenzen und Städte, siehe scripts/details.py. Offline verfügbar. */
function loadDetails() {
  details ??= fetch(`${import.meta.env.BASE_URL}details.json`).then(r => {
    if (!r.ok) throw new Error('details.json fehlt')
    return r.json()
  })
  details.catch(() => { details = undefined })
  return details
}

const RATIO = .54
const WIDTH = 340 // Bildpunkte am Handy, danach richten sich Schrift und Abstände
const shifts = [-360, 0, 360]

/** Linien im Ausschnitt als ein Pfad. */
function paths(lines: number[][], v: Frame) {
  let d = ''
  for (const line of lines) for (const shift of shifts) {
    const points: Point[] = []
    let [left, right, top, bottom] = [Infinity, -Infinity, Infinity, -Infinity]
    for (let i = 0; i < line.length; i += 2) {
      const [x, y] = project([line[i + 1] / 100, line[i] / 100 + shift])
      points.push([x, y])
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y)
    }
    if (right > v.left && left < v.left + v.width && bottom > v.top && top < v.top + v.height) d += toPath(points)
  }
  return d
}

interface Label { text: string; at: Point }

/** Karte mit der geflogenen Strecke. */
export function TrackMap({ track }: { track: Track }) {
  const [land, setLand] = useState('')
  const [data, setData] = useState<Details>()
  useEffect(() => {
    let current = true
    loadLand().then(d => { if (current) setLand(d) }, () => {})
    loadDetails().then(d => { if (current) setData(d) }, () => {})
    return () => { current = false }
  }, [])

  const { line, view, ends, unit } = useMemo(() => {
    const line = trackLine(track)
    const view = frame(line, RATIO)
    const unit = view.width / WIDTH
    const first = { text: track.dep, at: line[0] }, last = { text: track.arr, at: line.at(-1)! }
    const near = Math.abs(first.at[0] - last.at[0]) < 46 * unit && Math.abs(first.at[1] - last.at[1]) < 16 * unit
    const ends: Label[] = near && first.text === last.text ? [first] : [first, last]
    return { line, view, ends, unit }
  }, [track])

  const background = useMemo(() => {
    if (!data) return null
    const cities: Label[] = []
    const taken = [...ends]
    for (const [text, lon, lat] of data.cities) for (const shift of shifts) {
      const at = project([lat / 100, lon / 100 + shift])
      const [x, y] = [(at[0] - view.left) / unit, (at[1] - view.top) / unit]
      if (cities.length >= 8 || x < 6 || y < 12 || x > WIDTH - 10 - text.length * 6 || y > WIDTH * RATIO - 8) continue
      const free = taken.every(l => Math.abs(l.at[1] - at[1]) > 18 * unit ||
        (l.at[0] < at[0] ? at[0] - l.at[0] > (l.text.length * 8 + 14) * unit : l.at[0] - at[0] > (text.length * 6 + 14) * unit))
      if (free) { cities.push({ text, at }); taken.push({ text, at }) }
    }
    return { cities, rivers: paths(data.rivers, view), lakes: paths(data.lakes, view), borders: paths(data.borders, view) }
  }, [data, ends, unit, view])

  return (
    <section className="card trace">
      <h2>Flight track</h2>
      <svg role="img" aria-label={`Map with the flown track from ${track.dep} to ${track.arr}`}
        viewBox={`${view.left} ${view.top} ${view.width} ${view.height}`}>
        {shifts.map(shift => <g key={shift} transform={`translate(${shift})`}><Land d={land} /></g>)}
        {background && <>
          <path className="river" d={background.rivers} />
          <path className="lake" d={background.lakes} />
          <path className="border" d={background.borders} />
          {background.cities.map(c => <g key={c.text + c.at} className="city">
            <circle cx={c.at[0]} cy={c.at[1]} r={1.8 * unit} />
            <text x={c.at[0] + 5 * unit} y={c.at[1] + 3.5 * unit} fontSize={10 * unit} strokeWidth={3 * unit}>{c.text}</text>
          </g>)}
        </>}
        <path className="flown" d={'M' + line.map(p => p.map(n => n.toFixed(4)).join(' ')).join('L')} />
        {[line[0], line.at(-1)!].map((p, i) => <circle key={i} className="end" cx={p[0]} cy={p[1]} r={4 * unit} />)}
        {ends.map(e => <text key={e.text} className="end" x={e.at[0] + 7 * unit} y={e.at[1] + 4 * unit} fontSize={12 * unit} strokeWidth={3.5 * unit}>{e.text}</text>)}
      </svg>
      <dl>
        <div><dt>Take-off (UTC)</dt><dd>{clock(track.takeoff) || '–'}</dd></div>
        <div><dt>Landing (UTC)</dt><dd>{clock(track.landing) || '–'}</dd></div>
        <div><dt>Source</dt><dd>{track.source}</dd></div>
      </dl>
    </section>
  )
}
