import { useEffect, useState } from 'react'
import { buildDuties, dutyLimits, flightTimeLimits, maxStandby, rulesOf, type Duty, type LimitStatus } from './limits'
import { blockTime, defaultPostFlight, dutyTypes, formatMinutes, showDate, type Defaults, type Flight } from './model'
import { loadAirports, type Airports } from './night'
import { DutyRules } from './DutyRules'
import { RuleInfo, type RuleKey } from './RuleInfo'
import { LimitHistory } from './LimitHistory'
import { Icon, Segments } from './ui'

function LimitCard({ status: l, onShow }: { status: LimitStatus; onShow: () => void }) {
  const share = (minutes: number) => `${Math.min(100, (minutes / l.limit) * 100)}%`
  return (
    <section className="card limit-card">
      <h3>{l.name}<Icon name="stats" /></h3>
      <button aria-label={`Show history: ${l.name}`} onClick={onShow} />
      <p className="limit"><strong>{formatMinutes(l.done)}</strong> of {formatMinutes(l.limit)}</p>
      <div className="meter" role="meter" aria-label={l.name} aria-valuemin={0} aria-valuemax={l.limit} aria-valuenow={Math.min(l.done, l.limit)}
        aria-valuetext={`${formatMinutes(l.done)} of ${formatMinutes(l.limit)}`}>
        <i className="peak" style={{ width: share(l.peak) }} />
        <i className={l.done > l.limit ? 'over' : undefined} style={{ width: share(l.done) }} />
      </div>
      <p className={l.done > l.limit ? 'errors' : 'hint'}>
        {l.done > l.limit ? `Exceeded by ${formatMinutes(l.done - l.limit)}.` : `${formatMinutes(l.limit - l.done)} remaining.`}
      </p>
      {l.peak > l.done && (
        <p className={l.peak > l.limit ? 'errors' : undefined}>
          Including planned: up to {formatMinutes(l.peak)} on {showDate(l.peakDate)}
          {l.peak > l.limit && `, ${formatMinutes(l.peak - l.limit)} above the limit`}.
        </p>
      )}
    </section>
  )
}

const clock = (at: number) => new Date(at).toISOString().slice(11, 16)
const moment = (at: number) => `${showDate(new Date(at).toISOString().slice(0, 10))}, ${clock(at)}`
const show = (minutes: number) => formatMinutes(Math.round(minutes))

const nameOf = (f: Flight) => f.kind === 'fstd' ? 'Simulator' : dutyTypes.find(([key]) => key === f.dutyType)?.[1] ?? 'Duty'
const titleOf = (d: Duty) => d.flights.length
  ? [d.flights[0].dep, ...d.flights.map(f => f.arr)].join(' – ')
  : [...new Set(d.entries.map(nameOf))].join(', ')

function Period({ label, rule, from, to, max }: { label: string; rule: RuleKey; from: number; to: number; max?: number }) {
  const length = (to - from) / 60_000
  return (
    <div className="period">
      <span><span className="with-info">{label}<RuleInfo rule={rule} /></span><small>{moment(from)} – {clock(to)}</small></span>
      <strong className={max !== undefined && length > max ? 'bad' : undefined}>
        {show(length)}{max !== undefined && <small>max {show(max)}</small>}
      </strong>
    </div>
  )
}

/** Welche Regel die höchste FDP bestimmt. */
function fdpBasis(d: Duty) {
  if (d.inFlightRest) return `+${d.extraPilots} pilot${d.extraPilots === 2 ? 's' : ''}, class ${rulesOf(d).facility} rest facility`
  const report = d.reportLocal === undefined ? '' : `report ${String(Math.floor(d.reportLocal / 60)).padStart(2, '0')}:${String(d.reportLocal % 60).padStart(2, '0')}`
  return d.acclimatised === 'X' ? 'Acclimatisation unknown'
    : d.acclimatised === 'D' ? `Acclimatised to local time, ${report}` : `Home base time applies, ${report}`
}

function DutyCard({ duty: d, next, onOpen }: { duty: Duty; next?: Duty; onOpen: (f: Flight) => void }) {
  const standby = d.kind === 'standby' || d.kind === 'airport'
  const [editing, setEditing] = useState(false)
  const rules = d.fdp !== undefined ? rulesOf(d) : {}
  const max = rules.extendedFdp ? d.discretionMax : d.maxFdp
  const over = d.fdp !== undefined && d.maxFdp !== undefined && d.fdp > d.maxFdp
  const short = d.actualRest === undefined ? 0 : d.requiredRest - d.actualRest
  return (
    <section className="card">
      <h3>{titleOf(d)}{d.planned && ' (planned)'}</h3>
      {d.calledFrom && <p className="hint">Called out from standby.</p>}
      <Period label={standby ? 'Standby' : 'Duty period'} rule={standby ? 'standby' : 'dutyPeriod'} from={d.start} to={d.end} max={d.kind === 'standby' ? maxStandby : undefined} />
      {d.kind === 'standby' && <p className="hint">Counts as {show((d.end - d.start) / 240_000)} duty time (25 %).</p>}
      {d.fdpEnd !== undefined && <Period label="Flight duty period" rule="fdp" from={d.start} to={d.fdpEnd} max={max} />}
      {d.maxFdp !== undefined && <p className="hint">{fdpBasis(d)}{rules.extendedFdp && ', extended by commander’s discretion'}.</p>}
      {d.extraPilots > 0 && !rules.facility && <p className="hint">Augmented crew. Choose the rest facility to extend the maximum FDP.</p>}
      {over && !rules.extendedFdp && d.fdp! <= d.discretionMax! &&
        <p className="errors">Only possible with commander’s discretion (max {show(d.discretionMax!)}).</p>}
      {d.flights.length > 0 && (
        <div className="period">
          <span>Flight time
            {d.flights.map(f => (
              <small key={f.id}>{f.flightNumber} {f.dep} – {f.arr}, {f.off} – {f.on}{d.flights.length > 1 && `, ${show(blockTime(f.off, f.on) ?? 0)}`}</small>
            ))}
          </span>
          <strong>{show(d.flights.reduce((n, f) => n + (blockTime(f.off, f.on) ?? 0), 0))}</strong>
        </div>
      )}
      {d.reportMissing && <p className="errors">Report time is missing, so FDP and duty are too short. Add it to the flight.</p>}
      <div className="rest">
        {next?.calledFrom === d ? <p className="hint">Ended by call-out. Rest follows the next duty.</p> : <>
          <div className="period">
            <span><span className="with-info">Required rest<RuleInfo rule={d.restBasis.some(b => b.includes('time difference') || b.includes('local nights')) ? 'timeZones' : 'rest'} /></span>
              {d.restBasis.map(b => <small key={b}>{b}</small>)}</span>
            <strong>{show(d.requiredRest)}</strong>
          </div>
          {next && d.actualRest !== undefined
            ? <div className="period">
                <span>Actual rest<small>until {titleOf(next)}, {moment(next.start)}</small></span>
                <strong className={short > 0 ? 'bad' : undefined}>
                  {show(d.actualRest)}{short > 0 && <small>{show(short)} short</small>}
                </strong>
              </div>
            : <p className="hint">Next duty possible from {moment(d.end + d.requiredRest * 60_000)}.</p>}
        </>}
      </div>
      {d.fdp !== undefined && <button className="wide" onClick={() => setEditing(true)}>Crew and commander’s discretion</button>}
      {editing && <DutyRules duty={d} title={titleOf(d)} onClose={() => setEditing(false)} />}
      {d.entries.filter(f => f.kind === 'duty').map(f => (
        <button key={f.id} className="wide" onClick={() => onOpen(f)}>Edit {f.flightNumber || nameOf(f)}, {f.off} – {f.on}</button>
      ))}
    </section>
  )
}

export function LimitsView({ flights, defaults, onOpen, onNew }: {
  flights: Flight[]
  defaults: Defaults
  onOpen: (f: Flight) => void
  onNew: () => void
}) {
  const [view, setView] = useState<'limits' | 'duties'>('limits')
  const [shown, setShown] = useState<{ group: 'flight' | 'duty'; name: string } | null>(null)
  const [airports, setAirports] = useState<Airports>()
  useEffect(() => { loadAirports().then(setAirports, () => {}) }, [])
  const now = Date.now()
  const today = new Date(now).toISOString().slice(0, 10)
  const postFlight = defaults.postFlight ?? defaultPostFlight
  const duties = buildDuties(flights, { homeBase: defaults.homeBase, postFlight, airports })
  const upcoming = duties.filter(d => d.end >= now)
  const recent = duties.filter(d => d.end < now && d.start > now - 28 * 86_400_000).reverse()
  const limits = { flight: flightTimeLimits(flights, today), duty: dutyLimits(duties, today) }
  const cards = (group: 'flight' | 'duty') => (
    <div className="cards">
      {limits[group].map(l => <LimitCard key={l.name} status={l} onShow={() => setShown({ group, name: l.name })} />)}
    </div>
  )
  const history = shown && limits[shown.group].find(l => l.name === shown.name)
  const card = (d: Duty) =>
    <DutyCard key={d.entries[0].id} duty={d} next={duties[duties.indexOf(d) + 1]} onOpen={onOpen} />
  return (
    <>
      <header><h1>Limits</h1><button className="primary" onClick={onNew}>Add duty</button></header>
      {!defaults.homeBase && <p className="errors">Set your home base under More &gt; Defaults. Rest and FDP depend on it.</p>}
      <Segments label="View" value={view} onChange={setView} items={[['limits', 'Hours'], ['duties', 'Duties and rest']]} />
      {view === 'limits' && <>
        <h2 className="with-info">Flight time<RuleInfo rule="flightTime" /></h2>
        {cards('flight')}
        <h2 className="with-info">Duty time<RuleInfo rule="dutyTime" /></h2>
        {cards('duty')}
      </>}
      {history && <LimitHistory status={history} today={today} onClose={() => setShown(null)}
        note={shown.group === 'duty' && duties.some(d => d.reportMissing)
          ? 'Some flights have no report time. Their duty counts from off-block, so past values may be too low.' : undefined} />}
      {view === 'duties' && <>
        {upcoming.length + recent.length === 0 && <p className="hint">No upcoming duties and none in the last 28 days.</p>}
        {upcoming.length > 0 && <h2>Upcoming duties</h2>}
        {upcoming.map(card)}
        {recent.length > 0 && <h2>Last 28 days</h2>}
        {recent.map(card)}
      </>}
      <p className="hint">
        EASA limits from Regulation (EU) No 965/2012, ORO.FTL.205, 210, 225 and 235, and from CS-FTL.1, for flight crew.
        All times in UTC. Calendar duties without times are not counted. Post-flight duty: {postFlight} minutes.
        Not included: FDP extensions without in-flight rest, split duty, disruptive schedules, the 36-hour recovery rest and the 18-hour awake limit after standby. Your operator’s calculation is binding.
      </p>
    </>
  )
}
