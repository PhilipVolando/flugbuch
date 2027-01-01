import { useEffect, useRef, useState } from 'react'
import { maxFdpAcclimatised, maxFdpInFlightRest, maxFdpUnknown, nightsAtHome, type Duty } from './limits'
import { formatMinutes } from './model'

const EASA = 'https://www.easa.europa.eu/en/document-library/easy-access-rules/online-publications/easy-access-rules-air-operations'
const AIRCREW = 'https://www.easa.europa.eu/en/document-library/easy-access-rules/online-publications/easy-access-rules-aircrew-regulation-eu-no'

/**
 * Link auf eine Stelle in den Easy Access Rules. Die Kennung öffnet den Artikel, der Suchtext springt zum Absatz und
 * markiert ihn. Er muss auf der EASA-Seite einmalig sein. Findet der Browser ihn nicht, bleibt es beim Artikel.
 */
const at = (label: string, article: number, text: string, base = EASA): Source => {
  const id = `ERULES-1963177438-${article}`
  // Ein Bindestrich hat im Textanker eine eigene Bedeutung.
  return { label, url: `${base}?erules-id=${id}#${id}:~:text=${encodeURIComponent(text).replaceAll('-', '%2D')}` }
}

interface Source { label: string; url: string }
interface Table { head: string[]; rows: string[][] }
/** `text` und `tables` zeigen das Wesentliche, `details` ist eingeklappt. */
interface Rule { title: string; text: string[]; tables?: Table[]; details: string[]; sources: Source[] }

const sectors = [2, 3, 4, 5, 6, 7, 8, 9, 10]
const reportRanges = ['06:00–13:29', '13:30–13:59', '14:00–14:29', '14:30–14:59', '15:00–15:29', '15:30–15:59', '16:00–16:29', '16:30–16:59',
  '17:00–04:59', '05:00–05:14', '05:15–05:29', '05:30–05:44', '05:45–05:59']
const minutesOf = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5))
/** ORO.FTL.205 (b), Tabelle 2 und 3, aus derselben Berechnung wie die Grenzen. */
export const fdpTable: Table = {
  head: ['Report', '1–2', ...sectors.slice(1).map(String)],
  rows: [
    ...reportRanges.map(range => [range, ...sectors.map(n => formatMinutes(maxFdpAcclimatised(minutesOf(range), n)))]),
    ['Unknown state', ...sectors.map(n => n > 8 ? '–' : formatMinutes(maxFdpUnknown(n)))],
  ],
}
const rules = {
  flightTime: { title: 'Flight time limits', sources: [
    at('ORO.FTL.210 (b)', 12085, 'The total flight time of the sectors on which'),
  ], text: [
    'Block time as operating crew. All three limits apply at the same time.',
  ], tables: [{ head: ['Period', 'Maximum'], rows: [['28 consecutive days', '100 h'], ['Calendar year', '900 h'], ['12 calendar months', '1000 h']] }], details: [
    'The 28 days are today and the 27 days before. The 12 months include the current one: in March, everything since 1 April of the previous year counts.',
    'Positioning and simulator sessions are not flight time, but they are duty.',
  ] },
  dutyTime: { title: 'Duty time limits', sources: [
    at('ORO.FTL.210 (a)', 12085, 'The total duty periods to which'),
    at('Definition of duty, ORO.FTL.105 (10)', 11956, 'any task that a crew member performs'),
    at('Standby at 25 %, CS FTL.1.225 (b)(3)', 12185, 'of time spent on standby other than airport standby counts'),
  ], text: [
    'Flight duty, training, office work, positioning, airport standby and post-flight duty count in full. Standby at home or in a hotel counts at 25 %.',
  ], tables: [{ head: ['Consecutive days', 'Maximum'], rows: [['7', '60 h'], ['14', '110 h'], ['28', '190 h']] }], details: [
    'The 190 hours should be spread as evenly as practicable.',
    'The app counts in UTC days and splits a duty that runs past midnight between both days.',
  ] },
  dutyPeriod: { title: 'Duty period', sources: [
    at('Definition, ORO.FTL.105 (11)', 11956, 'a period which starts when a crew member'),
    at('Post-flight duty, ORO.FTL.210 (c)', 12085, 'Post-flight duty shall count as duty period'),
  ], text: [
    'From report until you are free of all duties, including post-flight duty. The flight duty period ends earlier, at the last on-block.',
    'Your next rest must be at least as long as this duty period.',
  ], details: [
    'It counts towards the 7, 14 and 28 day limits.',
    'Your operator sets the post-flight time. You can change it under More > Defaults, Duty limits.',
  ] },
  standby: { title: 'Standby', sources: [
    at('Home or hotel, CS FTL.1.225 (b)', 12185, 'the maximum duration of standby other than airport standby'),
    at('Airport, CS FTL.1.225 (a)', 12185, 'If an assigned FDP starts during airport standby'),
    at('Airport standby as duty, ORO.FTL.225 (c)', 12101, 'airport standby shall count in full'),
  ], text: [
    'After call-out, standby time above the threshold is taken off the maximum FDP. Example: standby from 08:00, report at 16:00. That is 2 hours above 6, so the maximum FDP is 2 hours shorter.',
  ], tables: [{ head: ['', 'Home or hotel', 'Airport'], rows: [['Maximum', '16 h', '16 h with FDP'], ['Counts as duty', '25 %', '100 %'], ['Threshold', '6 h', '4 h']] }], details: [
    'With in-flight rest, the threshold at home or in a hotel is 8 hours. Rest follows every standby, even without a call.',
    'If standby starts between 23:00 and 07:00, the time in that window does not count towards the reduction until you are contacted. The app does not know the time of the call, so its value may be stricter than required.',
    'Standby at home or in a hotel and FDP together should not keep you awake for more than 18 hours. The app does not check this.',
  ] },
  fdp: { title: 'Maximum flight duty period', sources: [
    at('Acclimatised, ORO.FTL.205 (b)(1)', 12065, 'The maximum daily FDP without the use of extensions'),
    at('Unknown state, ORO.FTL.205 (b)(2)', 12065, 'The maximum daily FDP when crew members are in an unknown state of acclimatisation shall be'),
    at('Consecutive night duties, CS FTL.1.205 (a)(1)', 12157, 'When establishing the maximum FDP for consecutive night duties'),
    { label: 'When night duties are consecutive, EASA FAQ', url: 'https://www.easa.europa.eu/en/faq/47617' },
    at('Definition of acclimatised, ORO.FTL.105 (1)', 11956, 'a state in which a crew member'),
    at('Definition of FDP, ORO.FTL.105 (12)', 11956, 'a period that commences when a crew member'),
  ], text: [
    'From report to the last on-block. Find your report time in the time zone you are acclimatised to, then the number of sectors.',
  ], tables: [fdpTable], details: [
    'Unknown state: after a time difference of 4 hours or more, you are neither acclimatised to the old nor to the new time zone for a while. It starts 48 hours after your first report and lasts until 72 hours for up to 6 hours of difference, 96 for up to 9 and 120 for up to 12.',
    'Before that, the time zone you departed from applies, afterwards local time. With less than 4 hours of difference, local time applies after 48 hours. Up to 2 hours of difference change nothing.',
    'Consecutive night duties allow at most 4 sectors each. Another duty that is not a night duty, or an extended recovery rest, separates them. The app warns you if there are more sectors, but not while your acclimatisation is unknown.',
    'In-flight rest allows more, call-out from standby may allow less. The app does not calculate the planned extension of up to 1 hour without in-flight rest, nor split duty.',
  ] },
  crew: { title: 'Augmented crew and in-flight rest', sources: [
    at('CS FTL.1.205 (c)', 12157, 'Extension of FDP due to in-flight rest'),
    at('Maximum FDP, CS FTL.1.205 (c)(2)', 12157, 'may be extended due to in-flight rest for flight crew'),
  ], text: [
    'Maximum FDP by rest facility, for up to 3 sectors. One hour more is allowed for up to 2 sectors if one of them has more than 9 hours of flight time.',
    'Each pilot needs 90 consecutive minutes of rest on board, or 2 hours if at the controls for landing.',
  ], tables: [{ head: ['Rest facility', '+1 pilot', '+2 pilots'], rows: ([1, 2, 3] as const).map(c => [`Class ${c}`, ...([1, 2] as const).map(n => formatMinutes(maxFdpInFlightRest(n, c, 1, 0)!))]) }], details: [
    'Class 1 is a flat or nearly flat bunk, separate from the flight deck and cabin. Class 2 is a cabin seat that reclines at least 45°, separated from passengers by at least a curtain. Class 3 is a seat that reclines at least 40°, with a curtain and no passenger next to it.',
    'Time in the rest facility still counts as FDP. The rest afterwards is at least 14 hours or as long as the duty period, whichever is longer.',
  ] },
  rest: { title: 'Minimum rest', sources: [
    at('At home base, ORO.FTL.235 (a)', 12113, 'The minimum rest period provided before undertaking an FDP starting at home base'),
    at('Away from home base, ORO.FTL.235 (b)', 12113, 'The minimum rest period provided before undertaking an FDP starting away from home base'),
    at('Travel time, AMC1 ORO.FTL.235 (b)', 12121, 'The time allowed for physiological needs should be'),
  ], text: [
    'At least as long as the preceding duty period, and never less than this:',
  ], tables: [{ head: ['Place', 'Minimum'], rows: [['Home base', '12 h'], ['Away from home base', '10 h'], ['Away, 4 h or more time difference', '14 h'], ['After in-flight rest', '14 h']] }], details: [
    'Away from home base, rest must include 8 hours of sleep opportunity, plus travel and 1 hour for meals and hygiene. If the hotel is more than 30 minutes away, rest grows by twice the excess: 45 minutes of travel turn 10:00 into 10:30.',
    'After returning to home base from a time difference of 4 hours or more, you need 2 to 5 local nights.',
    'If your operator provides suitable accommodation at home base, the rule for away from home base may apply there too. The app does not take this into account.',
    'At home base, the rest between a late finish or night duty and an early start must include a local night. The app does not check this.',
  ] },
  recovery: { title: 'Recurrent extended recovery rest', sources: [
    at('ORO.FTL.235 (d)', 12113, 'The minimum recurrent extended recovery rest period shall be'),
    at('60 hours, CS FTL.1.235 (a)(2)', 12215, 'If a crew member performs 4 or more night duties'),
    at('Early and late type, ORO.FTL.105 (8)', 11956, 'roster which disrupts the sleep'),
    at('Night duty, ORO.FTL.105 (9)', 11956, 'a duty period encroaching any portion'),
  ], text: [
    'At least 36 hours including 2 local nights. The next one must start within 168 hours (7 days) of the end of the last one.',
    'Twice every month, it must be at least 2 local days.',
    'After 4 or more night duties, early starts or late finishes since the last one, it must be at least 60 hours.',
  ], tables: [{ head: ['Local time', 'Early type', 'Late type'], rows: [['Early start', '05:00–05:59', '05:00–06:59'], ['Late finish', '23:00–01:59', '00:00–01:59'], ['Night duty', '02:00–04:59', '02:00–04:59']] }], details: [
    'A local night is 8 hours between 22:00 and 08:00. A local day runs from 00:00 to 24:00. The app counts a longer break once for every 2 days.',
    'A duty is a night duty if it touches any part of 02:00 to 04:59. The times apply in the time zone you are acclimatised to. Duties with unknown acclimatisation are not counted, and each duty counts once.',
  ] },
  operator: { title: 'Values set by your operator', sources: [
    at('Report time, ORO.FTL.205 (a)', 12065, 'define reporting times appropriate to each individual operation'),
    at('Post-flight duty, ORO.FTL.210 (c)', 12085, 'Post-flight duty shall count as duty period'),
    at('Travel time, AMC1 ORO.FTL.235 (b)', 12121, 'The time allowed for physiological needs should be'),
    at('Early and late type, ORO.FTL.105 (8)', 11956, 'roster which disrupts the sleep'),
  ], text: [
    'EASA gives no fixed times for these. Take them from your operations manual.',
    'The standard values of 60 and 30 minutes for report and post-flight duty, and the early type, are assumptions of this app, not EASA values.',
  ], details: [
    'Report before off-block applies only to flights without a report time. An earlier report makes both the FDP and the duty period longer.',
    'Post-flight duty counts as duty, not as FDP. It can also lengthen your next rest.',
    'Travel time to the accommodation matters above 30 minutes. The 10-hour minimum rest away from home base then grows by twice the excess.',
    'The authority of your operator sets the type of disruptive schedule. It decides which duties count as early start or late finish for the 60-hour recovery rest.',
  ] },
  timeZones: { title: 'Rest after time zone differences', sources: [
    at('At home base, CS FTL.1.235 (b)(3)(i)', 12215, 'At home base, if a rotation involves a'),
    at('Away from home base, CS FTL.1.235 (b)(3)(ii)', 12215, 'Away from home base, if an FDP involves a'),
    at('East and west, CS FTL.1.235 (b)(4)', 12215, 'transition, at least 3 local nights of rest'),
    at('Local night, ORO.FTL.105 (16)', 11956, 'a period of 8 hours falling between'),
  ], text: [
    'From a time difference of 4 hours. Away from home base, rest is at least 14 hours or as long as the duty period, whichever is longer.',
    'Back at home base, you need this many local nights, by time from first report until your return:',
  ], tables: [{ head: ['Difference', '< 48 h', '< 72 h', '< 96 h', '≥ 96 h'], rows: [6, 9, 12].map(h => [`up to ${h} h`, ...[0, 48, 72, 96].map(e => String(nightsAtHome(h * 60, e)))]) }], details: [
    'Changing between eastward and westward rotations, each with a time difference of 4 hours or more, requires at least 3 local nights at home base.',
    'A local night is 8 hours between 22:00 and 08:00 local time. If your rest starts after midnight, that night does not count.',
  ] },
  discretion: { title: 'Commander’s discretion', sources: [
    at('ORO.FTL.205 (f)', 12065, 'The conditions to modify the limits on flight duty'),
    at('Report to the authority, ORO.FTL.205 (f)(5)', 12065, 'Where the increase of an FDP or reduction of a rest period exceeds'),
  ], text: [
    'Only for unforeseen circumstances at or after report, never for planning.',
  ], tables: [{ head: ['', 'Limit'], rows: [['Maximum FDP', '+2 h'], ['With augmented crew', '+3 h'], ['Rest afterwards', 'min 10 h']] }], details: [
    'The commander first consults all crew members on their alertness and reports every use to the operator. If the change exceeds 1 hour, the operator sends the report to the authority within 28 days.',
    'If the limit is exceeded because of something unforeseen after take-off on the final sector, the flight may continue to the destination or alternate.',
    'If severe fatigue is possible, the commander must shorten the FDP or lengthen the rest.',
  ] },
  recency: { title: '90-day rule', sources: [
    at('Recent experience, FCL.060 (b)(1)', 10445, 'as PIC or co-pilot unless he or she has carried out', AIRCREW),
    at('Up to 120 days, FCL.060 (c)', 10445, 'In the case of commercial air transport, the 90-day period', AIRCREW),
  ], text: [
    'To carry passengers or fly commercially as PIC or co-pilot, you need at least 3 take-offs, approaches and landings as pilot flying in the preceding 90 days, in the same type or class or in a full flight simulator (FFS) for it. Flights as pilot monitoring do not count.',
    'Your roster does not show who will be pilot flying. The app therefore names flights that could count, not flights that will.',
  ], details: [
    'In commercial air transport the 90 days may be extended to 120 days if you fly under the supervision of a type rating instructor or examiner. After that, a training flight with an instructor is required, in the aircraft or an FFS.',
    'The app counts in UTC days and treats the A320 family and all A330 variants as one type each. Other types are counted separately, also within a class such as single-engine piston.',
    'Not checked: the extra night landing for a PIC without an instrument rating, and the separate rule for cruise relief co-pilots.',
  ] },
} satisfies Record<string, Rule>
export type RuleKey = keyof typeof rules

/** Feld einer Tabelle, das für einen bestimmten Dienst gilt. `column` zählt ohne die erste Spalte. */
interface Mark { row: number; column: number; note: string }

/** Feld der FDP-Tabelle für einen Dienst. Der Hinweis nennt das Ergebnis, wenn Ruhe an Bord oder Standby es ändern. */
export function fdpMark(d: Duty): Mark | undefined {
  if (d.maxFdp === undefined || d.reportLocal === undefined) return
  const unknown = d.acclimatised === 'X'
  const local = d.reportLocal
  const row = unknown ? reportRanges.length : reportRanges.findIndex(range => {
    const [from, to] = [minutesOf(range), minutesOf(range.slice(6))]
    return from <= to ? local >= from && local <= to : local >= from || local <= to
  })
  const count = d.flights.length
  const column = Math.min(Math.max(count, 2), 10) - 2
  const report = `${String(Math.floor(local / 60)).padStart(2, '0')}:${String(local % 60).padStart(2, '0')}`
  const basic = unknown ? maxFdpUnknown(count) : maxFdpAcclimatised(local, count)
  const reasons = [d.inFlightRest && 'in-flight rest', d.calledFrom && 'standby'].filter(Boolean).join(' and ')
  return { row, column, note: `This duty: ${unknown ? 'acclimatisation unknown' : `report ${report} in that time zone`}, ${count} sector${count === 1 ? '' : 's'}.` +
    (reasons && basic !== d.maxFdp ? ` With ${reasons}, the maximum is ${formatMinutes(Math.round(d.maxFdp))} instead of ${formatMinutes(basic)}.` : '') }
}

function RuleTable({ table: t, label, mark }: { table: Table; label: string; mark?: Mark }) {
  return (
    <div className="scroll" tabIndex={0} role="region" aria-label={label}>
      <table>
        <thead><tr>{t.head.map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{t.rows.map(([first, ...cells], r) => (
          <tr key={first}><th scope="row">{first}</th>{cells.map((c, i) => {
            const marked = mark?.row === r && mark.column === i
            return <td key={i} className={marked ? 'marked' : undefined} aria-current={marked || undefined}>{c}</td>
          })}</tr>
        ))}</tbody>
      </table>
    </div>
  )
}

function RuleDialog({ rule, mark, onClose }: { rule: Rule; mark?: Mark; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  // Sonst springt der Fokus auf den ersten Link und lange Texte öffnen am Ende.
  useEffect(() => {
    dialog.current?.showModal()
    heading.current?.focus()
    // Ein markiertes Feld weit rechts ist am Handy sonst nicht zu sehen.
    const cell = dialog.current?.querySelector<HTMLElement>('.marked')
    const box = cell?.closest('.scroll')
    if (cell && box) box.scrollLeft = cell.offsetLeft + cell.offsetWidth - box.clientWidth
  }, [])
  return (
    <dialog ref={dialog} className="sheet rule" aria-labelledby="rule-title" onClose={onClose}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div>
        <h2 id="rule-title" ref={heading} tabIndex={-1}>{rule.title}</h2>
        {rule.text.map(t => <p key={t}>{t}</p>)}
        {mark && <p><strong>{mark.note}</strong></p>}
        {rule.tables?.map(t => <RuleTable key={t.head.join()} table={t} label={rule.title} mark={mark} />)}
        <details><summary>More details</summary>{rule.details.map(t => <p key={t}>{t}</p>)}</details>
        <h3>Read the rule at EASA</h3>
        <ul>{rule.sources.map(x => <li key={x.label}><a href={x.url} target="_blank" rel="noreferrer">{x.label}</a></li>)}</ul>
        <p className="hint">This is a summary. The regulation and your operations manual apply.</p>
        <button type="button" className="wide" onClick={onClose}>Close</button>
      </div>
    </dialog>
  )
}

/** Kleines (i), das die Regel erklärt. */
export function RuleInfo({ rule, mark }: { rule: RuleKey; mark?: Mark }) {
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" className="info" aria-label={`About: ${rules[rule].title}`} onClick={() => setOpen(true)}><span>i</span></button>
    {open && <RuleDialog rule={rules[rule]} mark={mark} onClose={() => setOpen(false)} />}
  </>
}
