import { useMemo, useState } from 'react'
import { formatMinutes, showDate, totals, type Aircraft, type Flight } from './model'
import { confirmed, groupBy, typeOf, type Group } from './stats'
import { MapView } from './MapView'
import { Segments } from './ui'

function Table({ title, head, rows, limit }: { title: string; head: string; rows: Group[]; limit?: number }) {
  const [all, setAll] = useState(false)
  const shown = limit && !all ? rows.slice(0, limit) : rows
  if (!rows.length) return null
  return (
    <section className="card">
      <h2>{title}</h2>
      <table>
        <thead><tr><th>{head}</th><th>Flights</th><th>Hours</th></tr></thead>
        <tbody>
          {shown.map(r => <tr key={r.name}><td>{r.name}</td><td>{r.count}</td><td>{formatMinutes(r.minutes)}</td></tr>)}
        </tbody>
      </table>
      {limit && rows.length > limit &&
        <button className="wide" onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${rows.length}`}</button>}
    </section>
  )
}

export function StatsView({ flights, aircraft }: { flights: Flight[]; aircraft: Aircraft[] }) {
  const [year, setYear] = useState('')
  const [view, setView] = useState<'summary' | 'map' | 'aircraft' | 'routes' | 'airports'>('summary')
  const planes = new Map(aircraft.map(a => [a.id, a]))
  const years = [...new Set(flights.filter(f => !f.draft).map(f => f.date.slice(0, 4)))]
  const chosen = useMemo(() => flights.filter(f => !f.draft && f.date.startsWith(year)), [flights, year])
  const real = useMemo(() => confirmed(chosen), [chosen])
  const t = totals(chosen)
  const longest = real.reduce<Flight | undefined>((a, f) => (!a || f.total > a.total ? f : a), undefined)
  const byDate = (rows: Group[]) => rows.sort((a, b) => b.name.localeCompare(a.name))
  const numbers: [string, string][] = [
    ['Flights', String(real.length)],
    ['Hours', formatMinutes(t.total)],
    ['Average', formatMinutes(real.length ? Math.round(t.total / real.length) : 0)],
    ['PIC', formatMinutes(t.pic)],
    ['Co-pilot', formatMinutes(t.copilot)],
    ['PICUS', formatMinutes(t.picus)],
    ['Dual', formatMinutes(t.dual)],
    ...(t.instructor ? [['Instructor', formatMinutes(t.instructor)] as [string, string]] : []),
    ['Night', formatMinutes(t.night)],
    ['Night share', `${t.total ? Math.round((t.night / t.total) * 100) : 0}%`],
    ['Take-offs', String(t.takeoffs)],
    ['Landings', String(t.landings)],
    ['Airports', String(new Set(real.flatMap(f => [f.dep, f.arr])).size)],
    ['Simulator', formatMinutes(t.fstd)],
  ]
  return (
    <>
      <header>
        <h1>Statistics</h1>
        <select aria-label="Period" className="narrow" value={year} onChange={e => setYear(e.target.value)}>
          <option value="">All time</option>
          {years.map(y => <option key={y}>{y}</option>)}
        </select>
      </header>
      <Segments label="View" value={view} onChange={setView}
        items={[['summary', 'Summary'], ['map', 'Map'], ['aircraft', 'Aircraft'], ['routes', 'Routes'], ['airports', 'Airports']]} />
      {chosen.length === 0 && <p className="hint">No confirmed flights yet.</p>}
      {view === 'summary' && <>
        <dl className="tiles">
          {numbers.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
        {longest && <p className="card">Longest flight: <strong>{longest.dep} – {longest.arr}</strong>, {formatMinutes(longest.total)} on {showDate(longest.date)}</p>}
        {year
          ? <Table title="By month" head="Month"
              rows={byDate(groupBy(real, f => [f.date.slice(0, 7)])).map(r => ({ ...r, name: showDate(r.name) }))} />
          : <Table title="By year" head="Year" rows={byDate(groupBy(real, f => [f.date.slice(0, 4)]))} />}
      </>}
      {view === 'map' && <MapView flights={real} />}
      {view === 'aircraft' && <>
        <Table title="By aircraft type" head="Type" limit={5} rows={groupBy(real, f => [typeOf(f, planes)])} />
        <Table title="By registration" head="Registration"
          rows={groupBy(real, f => [planes.get(f.aircraftId)?.registration ?? f.aircraftId])} />
      </>}
      {view === 'routes' && <Table title="By route" head="Route" rows={groupBy(real, f => [`${f.dep} – ${f.arr}`])} />}
      {view === 'airports' && <Table title="By airport" head="Airport" rows={groupBy(real, f => [f.dep, f.arr])} />}
    </>
  )
}
