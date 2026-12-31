import { memo, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { project, routeLine, toPath, type Point } from './map'
import type { Flight } from './model'
import { loadAirports, type Airports } from './night'

interface View { x: number; y: number; width: number } // Mittelpunkt und Breite in Kartengrad
const world: View = { x: 180, y: 150, width: 360 }

let landPath: Promise<string> | undefined
/** Landflächen, siehe scripts/land.py. Die Datei liegt in der App und ist offline verfügbar. */
export function loadLand() {
  landPath ??= fetch(`${import.meta.env.BASE_URL}land.json`).then(r => {
    if (!r.ok) throw new Error('land.json fehlt')
    return r.json()
  }).then((rings: number[][]) => rings.map(ring => {
    const points: Point[] = []
    for (let i = 0; i < ring.length; i += 2) points.push(project([ring[i + 1] / 100, ring[i] / 100]))
    return `${toPath(points)}Z`
  }).join(''))
  landPath.catch(() => { landPath = undefined })
  return landPath
}

export const Land = memo(({ d }: { d: string }) => <path className="land" d={d} />)

export function MapView({ flights }: { flights: Flight[] }) {
  const [airports, setAirports] = useState<Airports>()
  const [land, setLand] = useState('')
  const [failed, setFailed] = useState(false)
  const [size, setSize] = useState({ width: 1, height: 1 })
  const [view, setView] = useState<View>(world)
  const box = useRef<HTMLDivElement>(null)
  const fingers = useRef(new Map<number, Point>())

  useEffect(() => {
    loadAirports().then(setAirports, () => setFailed(true))
    loadLand().then(setLand, () => setFailed(true))
    const observer = new ResizeObserver(([e]) => setSize({ width: e.contentRect.width, height: e.contentRect.height }))
    observer.observe(box.current!)
    return () => observer.disconnect()
  }, [])

  const { routes, places, unknown } = useMemo(() => {
    const routes = new Map<string, Point[]>()
    const visits = new Map<string, number>()
    const unknown = new Set<string>()
    for (const f of flights) {
      const from = airports?.positions[f.dep]
      const to = airports?.positions[f.arr]
      for (const [code, position] of [[f.dep, from], [f.arr, to]] as const)
        if (position) visits.set(code, (visits.get(code) ?? 0) + 1)
        else if (code) unknown.add(code)
      const key = [f.dep, f.arr].sort().join()
      if (from && to && f.dep !== f.arr && !routes.has(key)) routes.set(key, routeLine(from, to))
    }
    const places = [...visits].sort((a, b) => b[1] - a[1])
      .map(([code]) => ({ code, at: project(airports!.positions[code]) }))
    return { routes: [...routes], places, unknown: [...unknown] }
  }, [flights, airports])

  const ratio = size.height / size.width
  const clamp = (v: View): View => {
    const width = Math.min(360, Math.max(4, v.width))
    const half = Math.min(175, width * ratio / 2) // die Karte reicht von y = 0 bis 350
    return { width, x: Math.min(360, Math.max(0, v.x)), y: Math.min(350 - half, Math.max(half, v.y)) }
  }

  /** Ausschnitt mit allen geflogenen Strecken. */
  function fit() {
    const points = [...routes.flatMap(([, line]) => line), ...places.map(p => p.at)]
    if (!points.length) return setView(world)
    let [left, right, top, bottom] = [Infinity, -Infinity, Infinity, -Infinity]
    for (const [x, y] of points) {
      left = Math.min(left, x); right = Math.max(right, x)
      top = Math.min(top, y); bottom = Math.max(bottom, y)
    }
    setView(clamp({ x: (left + right) / 2, y: (top + bottom) / 2, width: Math.max(12, (right - left) * 1.25, (bottom - top) * 1.25 / ratio) }))
  }
  useEffect(fit, [routes, places, ratio])

  /** Zoomt so, dass der Punkt unter dem Finger oder Mauszeiger stehen bleibt. */
  const zoom = (factor: number, px = size.width / 2, py = size.height / 2) => setView(v => {
    const width = Math.min(360, Math.max(4, v.width * factor))
    const shift = (v.width - width) / size.width
    return clamp({ width, x: v.x + (px - size.width / 2) * shift, y: v.y + (py - size.height / 2) * shift })
  })

  const local = (e: { clientX: number; clientY: number }): Point => {
    const r = box.current!.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }

  // React meldet Radereignisse passiv an, deshalb hier von Hand.
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom
  useEffect(() => {
    const el = box.current!
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      zoomRef.current(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * (e.ctrlKey ? 0.012 : 0.004)), ...local(e))
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [])

  function move(e: PointerEvent) {
    const old = fingers.current.get(e.pointerId)
    if (!old) return
    const now = local(e)
    const other = [...fingers.current].find(([id]) => id !== e.pointerId)?.[1]
    fingers.current.set(e.pointerId, now)
    const half = other ? 2 : 1 // bei zwei Fingern zählt die Bewegung der Mitte
    setView(v => clamp({ ...v,
      x: v.x - (now[0] - old[0]) / half * v.width / size.width,
      y: v.y - (now[1] - old[1]) / half * v.width / size.width }))
    if (other) {
      const distance = (p: Point) => Math.max(20, Math.hypot(p[0] - other[0], p[1] - other[1]))
      zoom(distance(old) / distance(now), (now[0] + other[0]) / 2, (now[1] + other[1]) / 2)
    }
  }
  const release = (e: PointerEvent) => fingers.current.delete(e.pointerId)

  const unit = view.width / size.width // ein Bildpunkt in Kartengrad
  // Häufig angeflogene Plätze zuerst beschriften, überlappende Namen auslassen.
  const labels: { code: string; at: Point }[] = []
  for (const p of places)
    if (!labels.some(l => Math.abs(l.at[0] - p.at[0]) < 44 * unit && Math.abs(l.at[1] - p.at[1]) < 15 * unit)) labels.push(p)

  return (
    <>
      <div className="map" ref={box} onPointerMove={move} onPointerUp={release} onPointerCancel={release}
        onPointerDown={e => {
          if ((e.target as Element).closest('button')) return
          e.currentTarget.setPointerCapture(e.pointerId)
          fingers.current.set(e.pointerId, local(e))
        }}>
        <svg role="img" aria-label={`World map with ${routes.length} routes and ${places.length} airports`}
          viewBox={`${view.x - view.width / 2} ${view.y - view.width * ratio / 2} ${view.width} ${view.width * ratio}`}>
          {[-360, 0, 360].map(shift => <g key={shift} transform={`translate(${shift})`}><Land d={land} /></g>)}
          {[-360, 0, 360].map(shift => (
            <g key={shift} transform={`translate(${shift})`}>
              {routes.map(([key, line]) => <path key={key} className="track" d={toPath(line)} />)}
              {places.map(p => <circle key={p.code} cx={p.at[0]} cy={p.at[1]} r={3.5 * unit} />)}
              {labels.map(p => <text key={p.code} x={p.at[0] + 6 * unit} y={p.at[1] - 5 * unit} fontSize={11 * unit}>{p.code}</text>)}
            </g>
          ))}
        </svg>
        <div className="zoom">
          <button aria-label="Zoom in" onClick={() => zoom(0.6)}>+</button>
          <button aria-label="Zoom out" onClick={() => zoom(1 / 0.6)}>−</button>
          <button onClick={fit}>Fit</button>
        </div>
      </div>
      {failed && <p className="errors">The map could not be loaded. Please open the app again when you are online.</p>}
      {airports && unknown.length > 0 && <p className="hint">Not on the map, because the airport is unknown: {unknown.join(', ')}</p>}
    </>
  )
}
