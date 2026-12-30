import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { AircraftList } from './AircraftList'
import { BackupView } from './BackupView'
import { CrewView } from './CrewView'
import { DefaultsView } from './DefaultsView'
import { db } from './db'
import { FlightForm } from './FlightForm'
import { FlightList } from './FlightList'
import { LimitsView } from './LimitsView'
import { StatsView } from './StatsView'
import { startSync } from './sync'
import { noDefaults, type Flight } from './model'

type Tab = 'flights' | 'crew' | 'stats' | 'limits' | 'more'
const tabs: [Tab, string][] = [
  ['flights', 'Flights'], ['crew', 'Crew'], ['stats', 'Stats'], ['limits', 'Limits'], ['more', 'More'],
]
type More = 'aircraft' | 'defaults' | 'backup'
const morePages: [More, string][] = [['aircraft', 'Aircraft'], ['defaults', 'Defaults'], ['backup', 'Data']]

export function App() {
  const [tab, setTab] = useState<Tab>('flights')
  const [more, setMore] = useState<More>('aircraft')
  const [editing, setEditing] = useState<Flight | 'new' | null>(null)
  const flights = useLiveQuery(async () =>
    (await db.flights.toArray())
      .filter(f => !f.deleted)
      .sort((a, b) => (b.date + b.off).localeCompare(a.date + a.off)))
  const aircraft = useLiveQuery(async () =>
    (await db.aircraft.orderBy('id').toArray()).filter(a => !a.deleted))

  const defaults = useLiveQuery(async () => (await db.defaults.get('defaults')) ?? noDefaults)

  useEffect(startSync, [])

  if (!flights || !aircraft || !defaults) return null

  if (editing)
    return (
      <FlightForm
        flight={editing === 'new' ? null : editing}
        aircraft={aircraft}
        defaults={defaults}
        onClose={() => setEditing(null)}
      />
    )

  return (
    <>
      <main>
        {tab === 'flights' &&
          <FlightList flights={flights} aircraft={aircraft} defaults={defaults} onOpen={setEditing} onNew={() => setEditing('new')} />}
        {tab === 'crew' && <CrewView flights={flights} ownName={defaults.ownName ?? ''} />}
        {tab === 'stats' && <StatsView flights={flights} aircraft={aircraft} />}
        {tab === 'limits' && <LimitsView flights={flights} defaults={defaults} />}
        {tab === 'more' && <>
          <div className="pages">
            {morePages.map(([key, label]) => (
              <button key={key} aria-current={more === key ? 'page' : undefined} onClick={() => setMore(key)}>{label}</button>
            ))}
          </div>
          {more === 'aircraft' && <AircraftList aircraft={aircraft} />}
          {more === 'defaults' && <DefaultsView defaults={defaults} />}
          {more === 'backup' && <BackupView />}
        </>}
      </main>
      <nav>
        {tabs.map(([key, label]) => (
          <button key={key} aria-current={tab === key ? 'page' : undefined} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </nav>
    </>
  )
}
