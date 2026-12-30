import { useState } from 'react'
import { formatMinutes, showDate, totals, type Aircraft, type Flight } from './model'
import { confirmed, groupBy, typeOf, type Group } from './stats'

function Table({ title, head, rows }: { title: string; head: string; rows: Group[] }) {
  if (!rows.length) return null
  return (
    <section>
      <h2>{title}</h2>
      <table>
        <thead><tr><th>{head}</th><th>Flüge</th><th>Stunden</th></tr></thead>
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
    ['Flüge', String(real.length)],
    ['Stunden', formatMinutes(t.total)],
    ['Ø je Flug', formatMinutes(real.length ? Math.round(t.total / real.length) : 0)],
    ['Nacht', formatMinutes(t.night)],
    ['Nachtanteil', `${t.total ? Math.round((t.night / t.total) * 100) : 0} %`],
    ['Landungen', String(t.landings)],
    ['Flughäfen', String(new Set(real.flatMap(f => [f.dep, f.arr])).size)],
    ['Simulator', formatMinutes(t.fstd)],
  ]
  return (
    <>
      <header>
        <h1>Statistik</h1>
        <select aria-label="Zeitraum" className="narrow" value={year} onChange={e => setYear(e.target.value)}>
          <option value="">Gesamt</option>
          {years.map(y => <option key={y}>{y}</option>)}
        </select>
      </header>
      {chosen.length === 0 && <p className="hint">Noch keine bestätigten Flüge.</p>}
      <dl className="totals">
        {numbers.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      {longest && <p>Längster Flug: {longest.dep} – {longest.arr}, {formatMinutes(longest.total)} am {showDate(longest.date)}</p>}
      {year
        ? <Table title="Nach Monat" head="Monat"
            rows={byDate(groupBy(real, f => [f.date.slice(0, 7)])).map(r => ({ ...r, name: showDate(r.name) }))} />
        : <Table title="Nach Jahr" head="Jahr" rows={byDate(groupBy(real, f => [f.date.slice(0, 4)]))} />}
      <Table title="Nach Flugzeugtyp" head="Typ" rows={groupBy(real, f => [typeOf(f, planes)])} />
      <Table title="Nach Kennung" head="Kennung"
        rows={groupBy(real, f => [planes.get(f.aircraftId)?.registration ?? f.aircraftId])} />
      <Table title="Nach Strecke" head="Strecke" rows={groupBy(real, f => [`${f.dep} – ${f.arr}`])} />
      <Table title="Nach Flughafen" head="Flughafen" rows={groupBy(real, f => [f.dep, f.arr])} />
    </>
  )
}
