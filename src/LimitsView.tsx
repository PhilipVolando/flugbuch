import { flightTimeLimits } from './limits'
import { formatMinutes, showDate, type Flight } from './model'

export function LimitsView({ flights }: { flights: Flight[] }) {
  const limits = flightTimeLimits(flights, new Date().toISOString().slice(0, 10))
  return (
    <>
      <header><h1>Flugzeitgrenzen</h1></header>
      {limits.map(l => (
        <section className="card" key={l.name}>
          <h2>{l.name}</h2>
          <p className="limit"><strong>{formatMinutes(l.flown)}</strong> von {formatMinutes(l.limit)}</p>
          <progress max={l.limit} value={Math.min(l.flown, l.limit)} aria-label={`${l.name}: geflogen`} />
          <p className={l.flown > l.limit ? 'errors' : 'hint'}>
            {l.flown > l.limit
              ? `Grenze um ${formatMinutes(l.flown - l.limit)} überschritten.`
              : `Noch ${formatMinutes(l.limit - l.flown)} frei.`}
          </p>
          {l.peak > l.flown && (
            <p className={l.peak > l.limit ? 'errors' : undefined}>
              Mit geplanten Flügen: höchstens {formatMinutes(l.peak)} am {showDate(l.peakDate)}
              {l.peak > l.limit && `, das sind ${formatMinutes(l.peak - l.limit)} zu viel`}.
            </p>
          )}
        </section>
      ))}
      <p className="hint">
        Grenzen nach ORO.FTL.210 (b), Verordnung (EU) Nr. 965/2012. Gezählt werden nur Flüge in diesem Flugbuch, in UTC.
        Dienstzeiten, FDP und Ruhezeiten sind nicht enthalten. Verbindlich ist die Berechnung deines Betreibers.
      </p>
    </>
  )
}
