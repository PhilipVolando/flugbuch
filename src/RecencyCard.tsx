import { endOf, showDate, type Aircraft, type Flight } from './model'
import { recency, type Recency } from './recency'
import { RuleInfo } from './RuleInfo'

const short = (date: string) => showDate(date).slice(0, 6)
const movements = (n: number) => n === 1 ? '1 take-off and landing' : `${n} take-offs and landings`
const leg = (f: Flight) => `${short(f.date)}, ${f.dep} – ${f.arr}`

/** Zeitstrahl von heute über die geplanten Flüge bis zum Ablauf und dem ersten Flug danach. */
function Timeline({ r, today, until }: { r: Recency; today: string; until: string }) {
  const start = Date.parse(today)
  const span = Math.max(Date.parse(until), Date.parse(r.next?.date ?? until)) - start + 2 * 86_400_000
  const at = (date: string) => (Date.parse(date) - start) / span * 100
  const end = at(until)
  const last = r.chances.at(-1)
  const lastDay = last && endOf(last).slice(0, 10)
  const next = r.next && at(r.next.date)
  const label = (x: number, date: string, strong: boolean) =>
    <small key={date} className={strong ? 'strong' : undefined} style={{ left: `${x}%` }}>{short(date)}</small>
  return (
    <div className="timeline" aria-hidden="true">
      <i style={{ width: `${end}%` }} />
      <i className="after" style={{ left: `${end}%`, right: 0 }} />
      {r.chances.map((f, i) => <u key={f.id} className={i >= r.chances.length - r.needed ? 'last' : undefined}
        style={{ left: `${at(endOf(f).slice(0, 10))}%` }} />)}
      {next !== undefined && <u className="later" style={{ left: `${next}%` }} />}
      <s style={{ left: `${end}%` }} />
      {/* Beschriftungen, die sich überdecken würden, entfallen. Die Daten stehen im Text darüber. */}
      {end > 18 && <small className="today">Today</small>}
      {lastDay && at(lastDay) > 22 && end - at(lastDay) > 15 && label(at(lastDay), lastDay, true)}
      {label(Math.min(93, Math.max(7, end)), until, true)}
      {next !== undefined && next - end > 15 && next < 95 && label(next, r.next!.date, false)}
    </div>
  )
}

function Card({ r, today }: { r: Recency; today: string }) {
  const rule = <small className="with-info">90-day rule · {r.type}<RuleInfo rule="recency" /></small>
  if (!r.attention) return (
    <section className="card recency calm">
      <span className="dots" aria-hidden="true"><i /><i /><i /></span>
      <div><strong>Current until {showDate(r.validUntil!)}</strong>{rule}</div>
    </section>
  )
  if (!r.current || !r.validUntil) return (
    <section className="card recency short">
      {rule}
      <strong>{r.validUntil ? `Not current since ${showDate(r.validUntil)}` : 'Not current'}</strong>
      <p>{movements(r.needed)} missing in the last 90 days.</p>
    </section>
  )
  const enough = r.chances.length >= r.needed
  const last = r.chances.slice(-r.needed)
  return (
    <section className={enough ? 'card recency' : 'card recency short'}>
      {rule}
      <strong>{movements(r.needed)} needed by {short(r.validUntil)}</strong>
      {enough
        ? <p>{r.needed === 1 ? 'Last chance' : 'Last chances'}: {last.map((f, i) => <span key={f.id}>{i > 0 && ' and '}<b>{leg(f)}</b></span>)}</p>
        : <p>{r.chances.length ? <>Only <b>{leg(r.chances[0])}</b>{r.chances.length > 1 && <> and <b>{leg(r.chances[1])}</b></>} in your roster before then.</>
            : `No ${r.type} flight in your roster before then.`}
          {r.next && <> Next one: <b>{leg(r.next)}</b></>}</p>}
      <Timeline r={r} today={today} until={r.validUntil} />
    </section>
  )
}

/** 90-Tage-Regel mit Vorausschau aus dem Dienstplan. */
export function RecencyCard({ flights, aircraft }: { flights: Flight[]; aircraft: Aircraft[] }) {
  const now = new Date().toISOString().slice(0, 16)
  return <>{recency(flights, aircraft, now).map(r => <Card key={r.type} r={r} today={now.slice(0, 10)} />)}</>
}
