import { crewMembers, type Aircraft, type Flight } from './model'

export interface Group { name: string; count: number; minutes: number }

/** Fasst nach einem oder mehreren Schlüsseln je Flug zusammen, häufigste zuerst. */
export function groupBy(flights: Flight[], keys: (f: Flight) => string[]): Group[] {
  const groups = new Map<string, Group>()
  for (const f of flights)
    for (const name of new Set(keys(f).filter(Boolean))) {
      const g = groups.get(name) ?? { name, count: 0, minutes: 0 }
      g.count++
      g.minutes += f.total
      groups.set(name, g)
    }
  return [...groups.values()].sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name))
}

export const confirmed = (flights: Flight[]) => flights.filter(f => f.kind === 'flight' && !f.draft)

export interface Colleague { name: string; positions: string[]; flights: Flight[] }

/** Alle Personen aus bestätigten Flügen, ohne den eigenen Namen. Flüge müssen absteigend sortiert sein. */
export function colleagues(flights: Flight[], ownName: string): Colleague[] {
  const people = new Map<string, Colleague>()
  const own = ownName.trim().toLowerCase()
  for (const f of confirmed(flights))
    for (const { position, name } of crewMembers(f)) {
      const key = name.toLowerCase()
      if (key === own) continue
      const person = people.get(key) ?? { name, positions: [], flights: [] }
      if (position && !person.positions.includes(position)) person.positions.push(position)
      if (!person.flights.includes(f)) person.flights.push(f)
      people.set(key, person)
    }
  return [...people.values()].sort((a, b) => b.flights.length - a.flights.length || a.name.localeCompare(b.name))
}

export const typeOf = (f: Flight, aircraft: Map<string, Aircraft>) =>
  aircraft.get(f.aircraftId)?.icaoType || 'Ohne Typ'
