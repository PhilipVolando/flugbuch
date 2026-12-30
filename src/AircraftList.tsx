import type { Aircraft } from './model'

export function AircraftList({ aircraft }: { aircraft: Aircraft[] }) {
  return (
    <>
      <header><h1>Flugzeuge</h1></header>
      {aircraft.length === 0 &&
        <p className="hint">Flugzeuge erscheinen hier, sobald du den ersten Flug mit ihrer Kennung speicherst.</p>}
      <ul className="list">
        {aircraft.map(a => (
          <li key={a.id}>
            <div>
              <span>
                <strong>{a.registration}</strong>
                <small>{[a.manufacturer, a.type].filter(Boolean).join(' ')}</small>
              </span>
              <span className="time">{a.icaoType}</span>
            </div>
          </li>
        ))}
      </ul>
    </>
  )
}
