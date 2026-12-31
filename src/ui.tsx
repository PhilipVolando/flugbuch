const paths = {
  flights: 'M2.5 19.5h19M4 12.5l3 .6 4.4-1.2L6.6 6l2-.5 6.7 5 4-1.1c1-.3 2 .2 2.2 1 .2.9-.4 1.6-1.4 1.9L7.4 16 4 12.5z',
  limits: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3.5 2',
  stats: 'M4 20.5h16M6.5 17v-5M12 17V4.5M17.5 17V9',
  crew: 'M9 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-3.3 2.9-5.5 6.5-5.5s6.5 2.2 6.5 5.5M16 4.9a3.5 3.5 0 0 1 0 6.2M18 15c2.1.8 3.5 2.6 3.5 5',
  more: 'M4 7h16M4 12h16M4 17h16',
  expiries: 'M12 3l7.5 3v5.5c0 4.6-3.1 7.9-7.5 9.5-4.4-1.6-7.5-4.9-7.5-9.5V6L12 3zM8.7 12l2.3 2.3 4.3-4.6',
  aircraft: 'M12 2.5c-.9 0-1.5 1.2-1.5 2.7v4L3 13.5v2l7.5-2.2v4.5L8 19.7v1.5l4-1 4 1v-1.5l-2.5-1.9v-4.5L21 15.5v-2l-7.5-4.3v-4c0-1.5-.6-2.7-1.5-2.7z',
  defaults: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4zM9 19.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4z',
  expenses: 'M6 3.5h12v17l-3-2-3 2-3-2-3 2v-17zM9 8.5h6M9 12.5h6',
  sync: 'M20 11a8 8 0 0 0-14.3-4L3.5 9.2M3.5 4v5.2h5.2M4 13a8 8 0 0 0 14.3 4l2.2-2.2M20.5 20v-5.2h-5.2',
  calendar: 'M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v12a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V7A1.5 1.5 0 0 1 5 5.5zM3.5 10.5h17M8 3v4M16 3v4',
  files: 'M12 3.5v11M7.5 10.5l4.5 4.3 4.5-4.3M4 16.5V19a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-2.5',
  track: 'M5 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM19 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM7 17.6c6-.5 4-10.6 10-11.4',
  next: 'M9 5l7 7-7 7',
  done: 'M5 12.5l4.5 4.5L19 7.5',
  back: 'M15 5l-7 7 7 7',
}
export type IconName = keyof typeof paths

export const Icon = ({ name }: { name: IconName }) => (
  <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>
)

/** Umschalter zwischen den Ansichten eines Reiters. */
export function Segments<T extends string>({ label, items, value, onChange }: {
  label: string
  items: (readonly [T, string])[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div className="segments" role="group" aria-label={label}>
      {items.map(([key, text]) => (
        <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}>{text}</button>
      ))}
    </div>
  )
}
