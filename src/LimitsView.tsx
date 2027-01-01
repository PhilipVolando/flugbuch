import { useEffect, useState } from 'react'
import { legsOf, buildDuties, dutyLimits, flightTimeLimits, consecutiveNights, maxBetweenRecovery, maxNightSectors, maxStandby, recoveryRest, rulesOf, type Duty, type LimitStatus, type RecoveryBlock } from './limits'
import { aircraftKey, blockTime, dutyTypes, isPositioning, facilitiesOf, formatMinutes, operatorValues, showDate, type Aircraft, type Defaults, type Flight } from './model'
import { loadAirports, type Airports } from './night'
import { DutyRules } from './DutyRules'
import { fdpMark, RuleInfo, type RuleKey } from './RuleInfo'
import { OperatorNotice } from './OperatorValues'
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
  ? [legsOf(d)[0]?.dep ?? d.flights[0].dep, ...(legsOf(d).length ? legsOf(d) : d.flights).map(f => f.arr)].join(' – ')
  : [...new Set(d.entries.map(f => isPositioning(f) ? `Positioning ${f.dep} – ${f.arr}` : nameOf(f)))].join(', ')

function Period({ label, rule, mark, from, to, max }: { label: string; rule: RuleKey; mark?: ReturnType<typeof fdpMark>; from: number; to: number; max?: number }) {
  const length = (to - from) / 60_000
  return (
    <div className="period">
      <span><span className="with-info">{label}<RuleInfo rule={rule} mark={mark} /></span><small>{moment(from)} – {clock(to)} UTC</small></span>
      <strong className={max !== undefined && length > max ? 'bad' : undefined}>
        {show(length)}{max !== undefined && <small>max {show(max)}</small>}
      </strong>
    </div>
  )
}

/** Welche Regel die höchste FDP bestimmt. */
function fdpBasis(d: Duty) {
  if (d.inFlightRest) return `+${d.extraPilots} pilot${d.extraPilots === 2 ? 's' : ''}, class ${d.facility} rest facility`
  const report = d.reportLocal === undefined ? '' : `report ${String(Math.floor(d.reportLocal / 60)).padStart(2, '0')}:${String(d.reportLocal % 60).padStart(2, '0')}`
  return d.acclimatised === 'X' ? 'Acclimatisation unknown'
    : d.acclimatised === 'D' ? `Acclimatised to local time, ${report} (not UTC)` : `Home base time applies, ${report} (not UTC)`
}

const monthName = (month: string) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })

/** Verlängerte Ruhe: laufender und kommende Zeiträume, dazu Überschreitungen der letzten 28 Tage. */
function RecoveryCard({ blocks, months, now }: { blocks: RecoveryBlock[]; months: Map<string, number>; now: number }) {
  const over = (b: RecoveryBlock) => (b.end - b.start) / 60_000 > maxBetweenRecovery
  const tooShort = (b: RecoveryBlock) => b.until !== undefined && (b.until - b.end) / 60_000 < b.minimum
  const rows = blocks.filter(b => (b.until ?? Infinity) > now || ((over(b) || tooShort(b)) && b.end > now - 28 * 86_400_000))
  const lastEnd = blocks.at(-1)?.end ?? 0
  const firstStart = blocks[0]?.start ?? Infinity
  const monthOf = (at: number) => new Date(at).toISOString().slice(0, 7)
  const shown = [...new Set([monthOf(now), ...blocks.filter(b => b.end > now).flatMap(b => [monthOf(b.start), monthOf(b.end)])])]
    .filter(m => m >= monthOf(now) && firstStart !== Infinity && m >= monthOf(firstStart)).sort()
  // Nur ein Monat, der ganz mit Einträgen abgedeckt ist, lässt sich beurteilen.
  const tooFew = (m: string) => (months.get(m) ?? 0) < 2 && monthOf(firstStart) < m && monthOf(lastEnd) > m
  return (
    <section className="card">
      {rows.length === 0 && <p className="hint">No duties entered.</p>}
      {rows.map(b => (
        <div key={b.start}>
          <div className="period">
            <span>Between recovery rests<small>{moment(b.start)} – {moment(b.start).slice(0, -5) === moment(b.end).slice(0, -5) ? clock(b.end) : moment(b.end)} UTC</small></span>
            <strong className={over(b) ? 'bad' : undefined}>{show((b.end - b.start) / 60_000)}<small>max {show(maxBetweenRecovery)}</small></strong>
          </div>
          {b.until !== undefined
            ? <div className="period"><span>Recovery rest<small>until {moment(b.until)} UTC</small>
                  {b.minimum > 2160 && <small>After {b.disruptive} night, early or late duties.</small>}</span>
                <strong className={tooShort(b) ? 'bad' : undefined}>{show((b.until - b.end) / 60_000)}<small>min {show(b.minimum)}</small></strong></div>
            : <p className="hint">No later duty is known. If more duties follow, the next recovery rest must start by {moment(b.start + maxBetweenRecovery * 60_000)} UTC{b.minimum > 2160 && ` and last at least ${show(b.minimum)}, after ${b.disruptive} night, early or late duties`}.</p>}
        </div>
      ))}
      <div className="rest">
        {shown.map(m => {
          const count = months.get(m) ?? 0
          return (
            <div key={m} className="period">
              <span>Rests of 2 local days<small>{monthName(m)}</small></span>
              <strong className={tooFew(m) ? 'bad' : undefined}>{count}<small>min 2</small></strong>
            </div>
          )
        })}
      </div>
    </section>
  )
}

function DutyCard({ duty: d, type, next, recovery, nights, onOpen }: { duty: Duty; type: string; next?: Duty; recovery: boolean; nights: boolean; onOpen: (f: Flight) => void }) {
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
      {d.fdpEnd !== undefined && <Period label="Flight duty period" rule="fdp" mark={fdpMark(d)} from={d.start} to={d.fdpEnd} max={max} />}
      {d.maxFdp !== undefined && <p className="hint">{fdpBasis(d)}{rules.extendedFdp && ', extended by commander’s discretion'}.</p>}
      {d.extraPilots > 0 && !d.facility && <p className="hint">Augmented crew. Choose the rest facility to extend the maximum FDP.</p>}
      {over && !rules.extendedFdp && d.fdp! <= d.discretionMax! &&
        <p className="errors">Only possible with commander’s discretion (max {show(d.discretionMax!)}).</p>}
      {d.disruptive && <p className="hint">{d.disruptive}.</p>}
      {nights && d.flights.length > maxNightSectors &&
        <p className="errors">{d.flights.length} sectors. Consecutive night duties allow at most {maxNightSectors} sectors each.</p>}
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
      {d.entries.filter(isPositioning).map(f => {
        // Vor dem letzten eigenen Flug gehört sie zur FDP, danach nur noch zur Dienstzeit.
        const inFdp = d.fdpEnd !== undefined && Date.parse(`${f.date}T${f.off}Z`) < d.fdpEnd
        return (
          <div key={f.id} className="period">
            <span>Positioning<small>{f.flightNumber} {f.dep} – {f.arr}, {f.off} – {f.on}</small>
              <small>{inFdp ? 'Counts as duty and FDP, not as a sector or flight time.' : 'Counts as duty, not as FDP or flight time.'}</small></span>
            <strong>{show(blockTime(f.off, f.on) ?? 0)}</strong>
          </div>
        )
      })}
      {d.reportMissing && <p className="errors">Report time is missing. Counted from {clock(d.start)} UTC, based on your operator values. Add the actual time to the flight.</p>}
      <div className="rest">
        {next?.calledFrom === d ? <p className="hint">Ended by call-out. Rest follows the next duty.</p> : <>
          <div className="period">
            <span><span className="with-info">Required rest<RuleInfo rule={d.restBasis.some(b => b.includes('time difference') || b.includes('local nights')) ? 'timeZones' : 'rest'} /></span>
              {d.restBasis.map(b => <small key={b}>{b}</small>)}</span>
            <strong>{show(d.requiredRest)}</strong>
          </div>
          {next && d.actualRest !== undefined
            ? <div className="period">
                <span>Actual rest<small>until {titleOf(next)}, {moment(next.start)} UTC</small>{recovery && <small>Counts as recovery rest.</small>}</span>
                <strong className={short > 0 ? 'bad' : undefined}>
                  {show(d.actualRest)}{short > 0 && <small>{show(short)} short</small>}
                </strong>
              </div>
            : <p className="hint">Next duty possible from {moment(d.end + d.requiredRest * 60_000)} UTC.</p>}
        </>}
      </div>
      {d.fdp !== undefined && <button className="wide" onClick={() => setEditing(true)}>Crew and commander’s discretion</button>}
      {editing && <DutyRules duty={d} type={type} title={titleOf(d)} onClose={() => setEditing(false)} />}
      {d.entries.filter(f => f.kind === 'duty').map(f => (
        <button key={f.id} className="wide" onClick={() => onOpen(f)}>Edit {isPositioning(f) ? `positioning ${f.dep} – ${f.arr}` : f.flightNumber || nameOf(f)}, {f.off} – {f.on}</button>
      ))}
    </section>
  )
}

export function LimitsView({ flights, aircraft, defaults, onOpen, onNew }: {
  flights: Flight[]
  aircraft: Aircraft[]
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
  const operator = operatorValues(defaults)
  const facilities = facilitiesOf(defaults)
  const types = new Map(aircraft.map(a => [a.id, a.icaoType]))
  const typeOf = (f: Flight) => f.draft?.type || types.get(f.draft ? aircraftKey(f.draft.registration) : f.aircraftId) || ''
  const facilityOf = (f: Flight) => facilities[typeOf(f)] || undefined
  const options = { homeBase: defaults.homeBase, airports, facilityOf, ...operator }
  const duties = buildDuties(flights, options)
  const recovery = recoveryRest(duties, options)
  const nights = consecutiveNights(duties, recovery.blocks)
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
    <DutyCard key={d.entries[0].id} duty={d} type={d.flights.length ? typeOf(d.flights[0]) : ''} next={duties[duties.indexOf(d) + 1]}
      recovery={recovery.blocks.some(b => b.last === d)} nights={nights.has(d)} onOpen={onOpen} />
  return (
    <>
      <header><h1>Limits</h1><button className="primary" onClick={onNew}>Add duty</button></header>
      {!defaults.homeBase && <p className="errors">Set your home base under More &gt; Defaults. Rest and FDP depend on it.</p>}
      <OperatorNotice defaults={defaults} />
      <Segments label="View" value={view} onChange={setView} items={[['limits', 'Hours'], ['duties', 'Duties and rest']]} />
      <p className="utc"><strong>All times UTC</strong></p>
      {view === 'limits' && <>
        <h2 className="with-info">Flight time<RuleInfo rule="flightTime" /></h2>
        {cards('flight')}
        <h2 className="with-info">Duty time<RuleInfo rule="dutyTime" /></h2>
        {cards('duty')}
        <h2 className="with-info">Recovery rest<RuleInfo rule="recovery" /></h2>
        <RecoveryCard {...recovery} now={now} />
      </>}
      {history && <LimitHistory status={history} today={today} onClose={() => setShown(null)}
        note={shown.group === 'duty' && duties.some(d => d.reportMissing)
          ? 'Some flights have no report time. Their duty starts at the report time from your operator values, so past values may differ.' : undefined} />}
      {view === 'duties' && <>
        {upcoming.length + recent.length === 0 && <p className="hint">No upcoming duties and none in the last 28 days.</p>}
        {upcoming.length > 0 && <h2>Upcoming duties</h2>}
        {upcoming.map(card)}
        {recent.length > 0 && <h2>Last 28 days</h2>}
        {recent.map(card)}
      </>}
      <p className="hint">
        EASA limits from Regulation (EU) No 965/2012, ORO.FTL.205, 210, 225 and 235, and from CS-FTL.1, for flight crew.
        All times in UTC. Calendar duties without times are not counted. Report {operator.reportBefore} minutes before off-block if missing, post-flight duty {operator.postFlight} minutes (More &gt; Defaults).
        Not included: FDP extensions without in-flight rest, split duty, the local night between a late and an early duty at home base, and the 18-hour awake limit after standby. Your operator’s calculation is binding.
      </p>
    </>
  )
}
