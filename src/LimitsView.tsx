import { useEffect, useState } from 'react'
import { buildDuties, dutyLimits, flightTimeLimits, type Duty, type LimitStatus } from './limits'
import { defaultPostFlight, dutyTypes, formatMinutes, showDate, type Defaults, type Flight } from './model'
import { loadAirports, type Airports } from './night'

function LimitCard({ status: l }: { status: LimitStatus }) {
  return (
    <section className="card">
      <h3>{l.name}</h3>
      <p className="limit"><strong>{formatMinutes(l.done)}</strong> of {formatMinutes(l.limit)}</p>
      <progress max={l.limit} value={Math.min(l.done, l.limit)} aria-label={l.name} />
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

function DutyCard({ duty: d }: { duty: Duty }) {
  const start = new Date(d.start).toISOString()
  const title = d.flights.length
    ? [d.flights[0].dep, ...d.flights.map(f => f.arr)].join(' – ')
    : d.entry.kind === 'fstd' ? 'Simulator' : dutyTypes.find(([key]) => key === d.entry.dutyType)?.[1]
  const row = (label: string, value: number, limit: number | undefined, exceeded: boolean, limitLabel: string) => (
    <div className={exceeded ? 'errors' : undefined}>
      <dt>{label}</dt>
      <dd>{formatMinutes(Math.round(value))}{limit !== undefined && <small>{limitLabel} {formatMinutes(Math.round(limit))}</small>}</dd>
    </div>
  )
  return (
    <section className="card">
      <h3>{title}{d.planned && ' (planned)'}</h3>
      <p className="hint">{showDate(start.slice(0, 10))}, {d.reportMissing ? 'off-block' : 'start'} {start.slice(11, 16)} UTC</p>
      <dl className="totals">
        {d.fdp !== undefined && row('FDP', d.fdp, d.maxFdp, d.maxFdp !== undefined && d.fdp > d.maxFdp, 'max')}
        {row('Duty period', (d.end - d.start) / 60_000, undefined, false, '')}
        {d.rest !== undefined && row('Rest before', d.rest, d.minRest, d.rest < d.minRest!, 'min')}
      </dl>
      {d.reportMissing && <p className="errors">Report time is missing, so FDP and duty are too short. Add it to the flight.</p>}
    </section>
  )
}

export function LimitsView({ flights, defaults }: { flights: Flight[]; defaults: Defaults }) {
  const [airports, setAirports] = useState<Airports>()
  useEffect(() => { loadAirports().then(setAirports, () => {}) }, [])
  const now = Date.now()
  const today = new Date(now).toISOString().slice(0, 10)
  const postFlight = defaults.postFlight ?? defaultPostFlight
  const duties = buildDuties(flights, { homeBase: defaults.homeBase, postFlight, airports })
  const upcoming = duties.filter(d => d.end >= now)
  const recent = duties.filter(d => d.end < now && d.start > now - 28 * 86_400_000).reverse()
  return (
    <>
      <header><h1>Limits</h1></header>
      {!defaults.homeBase && <p className="errors">Set your home base under More &gt; Defaults. Rest and FDP depend on it.</p>}
      <h2>Flight time</h2>
      {flightTimeLimits(flights, today).map(l => <LimitCard key={l.name} status={l} />)}
      <h2>Duty time</h2>
      {dutyLimits(duties, today).map(l => <LimitCard key={l.name} status={l} />)}
      {upcoming.length > 0 && <h2>Upcoming duties</h2>}
      {upcoming.map(d => <DutyCard key={d.entry.id} duty={d} />)}
      {recent.length > 0 && <h2>Last 28 days</h2>}
      {recent.map(d => <DutyCard key={d.entry.id} duty={d} />)}
      <p className="hint">
        EASA limits from Regulation (EU) No 965/2012, ORO.FTL.205, 210 and 235, for a basic (non-augmented) crew.
        Only entries in this logbook count. Post-flight duty: {postFlight} minutes.
        Not included: FDP extensions, augmented crew, split duty, commander’s discretion, additional rest for time zone
        differences and the 36-hour recovery rest. Your operator’s calculation is binding.
      </p>
    </>
  )
}
