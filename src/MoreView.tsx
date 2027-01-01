import { useState } from 'react'
import { AircraftList } from './AircraftList'
import { BackupView } from './BackupView'
import { CalendarFile } from './CalendarFile'
import { CalendarLink } from './CalendarLink'
import { DefaultsView } from './DefaultsView'
import { ExpiryView } from './ExpiryView'
import { ExpensesView } from './ExpensesView'
import { SyncSettings } from './SyncSettings'
import type { Aircraft, Defaults, Expiry, Flight } from './model'
import { Icon } from './ui'

export type Page = 'expiries' | 'aircraft' | 'defaults' | 'expenses' | 'sync' | 'calendar' | 'files'
const groups: { title: string; pages: [Page, string, string][] }[] = [
  { title: 'Logbook', pages: [
    ['expiries', 'Expiry dates', 'Medical, ratings and language proficiency'],
    ['aircraft', 'Aircraft', 'Registrations, types and simulators'],
    ['defaults', 'Defaults', 'Home base, new flights and visible fields'],
  ] },
  { title: 'Tax', pages: [
    ['expenses', 'Work expenses', 'Travel, hotels and other costs for your tax return'],
  ] },
  { title: 'Data', pages: [
    ['sync', 'Sync', 'Keep your devices up to date'],
    ['calendar', 'Calendar', 'Calendar link, roster PDF or calendar file'],
    ['files', 'Import and export', 'Existing logbook, PDF and backup file'],
  ] },
]

export function MoreView({ aircraft, flights, roster, defaults, expiries, start, onPosition }: {
  aircraft: Aircraft[]
  flights: Flight[]
  roster: Flight[] // samt Standby und anderen Diensten
  defaults: Defaults
  expiries: Expiry[]
  start: Page | null
  onPosition: (f: Flight) => void
}) {
  const [page, setPage] = useState<Page | null>(start)

  function go(next: Page | null) {
    setPage(next)
    window.scrollTo(0, 0)
  }

  if (page === 'expenses') return <ExpensesView flights={roster} homeBase={defaults.homeBase ?? ''} onPosition={onPosition} onBack={() => go(null)} />
  if (page)
    return (
      <>
        <button className="back" onClick={() => go(null)}><Icon name="back" />More</button>
        {page === 'expiries' && <ExpiryView expiries={expiries} />}
        {page === 'aircraft' && <AircraftList aircraft={aircraft} flights={flights} />}
        {page === 'defaults' && <DefaultsView defaults={defaults} aircraft={aircraft} />}
        {page === 'sync' && <><header><h1>Sync</h1></header><div className="card"><SyncSettings /></div></>}
        {page === 'calendar' && <><header><h1>Calendar</h1></header><section className="card"><h2>Calendar link</h2><CalendarLink /></section><CalendarFile /></>}
        {page === 'files' && <BackupView defaults={defaults} />}
      </>
    )
  return (
    <>
      <header><h1>More</h1></header>
      {groups.map(g => (
        <section key={g.title}>
          <h2>{g.title}</h2>
          <ul className="list">
            {g.pages.map(([key, label, hint]) => (
              <li key={key}>
                <button onClick={() => go(key)}>
                  <Icon name={key} />
                  <span className="grow"><strong>{label}</strong><small>{hint}</small></span>
                  <Icon name="next" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}
