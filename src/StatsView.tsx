import { useState } from 'react'
import { formatMinutes, showDate, totals, type Aircraft, type Flight } from './model'
import { confirmed, groupBy, typeOf, type Group } from './stats'

function Table({ title, head, rows }: { title: string; head: string; rows: Group[] }) {
  if (!rows.length) return null
  return (
    <section>
      <h2>{title}</h2>
      <table>
        <thead><tr><th>{head}</th><th>Flights</th><th>Hours</th></tr></thead>
        <tbody>
          {rows.map(r => <tr key={r.name}><td>{r.name}</td><td>{r.count}</td><td>{formatMinutes(r.minutes)}</td></tr>)}
        </tbody>
      </table>
    </section>
  )
}

export function StatsView({ flights, aircraft }: { flights: Flight[]; aircraft: Aircraft[] }) {
  const [year, setYear] = useState('')
  const planes = new Map(aircraft.map(a => [a.id, a]))
  const years = [...new Set(flights.filter(f => !f.draft).map(f => f.date.slice(0, 4)))]
  const chosen = flights.filter(f => !f.draft && f.date.startsWith(year))
  const real = confirmed(chosen)
  const t = totals(chosen)
  const longest = real.reduce<Flight | undefined>((a, f) => (!a || f.total > a.total ? f : a), undefined)
  const byDate = (rows: Group[]) => rows.sort((a, b) => b.name.localeCompare(a.name))
  const numbers: [string, string][] = [
    ['Flights', String(real.length)],
    ['Hours', formatMinutes(t.total)],
    ['Average', formatMinutes(real.length ? Math.round(t.total / real.length) : 0)],
    ['Night', formatMinutes(t.night)],
    ['Night share', `${t.total ? Math.round((t.night / t.total) * 100) : 0}%`],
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
      {chosen.length === 0 && <p className="hint">No confirmed flights yet.</p>}
      <dl className="totals">
        {numbers.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      {longest && <p>Longest flight: {longest.dep} – {longest.arr}, {formatMinutes(longest.total)} on {showDate(longest.date)}</p>}
      {year
        ? <Table title="By month" head="Month"
            rows={byDate(groupBy(real, f => [f.date.slice(0, 7)])).map(r => ({ ...r, name: showDate(r.name) }))} />
        : <Table title="By year" head="Year" rows={byDate(groupBy(real, f => [f.date.slice(0, 4)]))} />}
      <Table title="By aircraft type" head="Type" rows={groupBy(real, f => [typeOf(f, planes)])} />
      <Table title="By registration" head="Registration"
        rows={groupBy(real, f => [planes.get(f.aircraftId)?.registration ?? f.aircraftId])} />
      <Table title="By route" head="Route" rows={groupBy(real, f => [`${f.dep} – ${f.arr}`])} />
      <Table title="By airport" head="Airport" rows={groupBy(real, f => [f.dep, f.arr])} />
    </>
  )
}
