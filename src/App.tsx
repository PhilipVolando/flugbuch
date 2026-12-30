import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { AircraftList } from './AircraftList'
import { BackupView } from './BackupView'
import { DefaultsView } from './DefaultsView'
import { db } from './db'
import { FlightForm } from './FlightForm'
import { FlightList } from './FlightList'
import { startSync } from './sync'
import { noDefaults, type Flight } from './model'

type Tab = 'flights' | 'aircraft' | 'defaults' | 'backup'
const tabs: [Tab, string][] = [['flights', 'Flüge'], ['aircraft', 'Flugzeuge'], ['defaults', 'Standards'], ['backup', 'Daten']]

export function App() {
  const [tab, setTab] = useState<Tab>('flights')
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
          <FlightList flights={flights} aircraft={aircraft} onOpen={setEditing} onNew={() => setEditing('new')} />}
        {tab === 'aircraft' && <AircraftList aircraft={aircraft} />}
        {tab === 'defaults' && <DefaultsView defaults={defaults} />}
        {tab === 'backup' && <BackupView />}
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
