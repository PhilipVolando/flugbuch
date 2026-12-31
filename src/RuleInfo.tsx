import { useEffect, useRef, useState } from 'react'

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
interface Rule { title: string; text: string[]; sources: Source[] }
const rules = {
  flightTime: { title: 'Flight time limits', sources: [
    at('ORO.FTL.210 (b)', 12085, 'The total flight time of the sectors on which'),
  ], text: [
    'Block time as operating crew is limited to 100 hours in any 28 consecutive days, 900 hours in a calendar year and 1000 hours in any 12 consecutive calendar months. All three apply at the same time.',
    'The 28 days move forward every day: today and the 27 days before it count. A flight drops out of the total on the 29th day.',
    'The calendar year starts again at zero on 1 January. The 12 months do not: in March, everything since 1 April of the previous year counts.',
    'Flights as a passenger (positioning) and simulator sessions are not flight time, but they are duty.',
  ] },
  dutyTime: { title: 'Duty time limits', sources: [
    at('ORO.FTL.210 (a)', 12085, 'The total duty periods to which'),
    at('Definition of duty, ORO.FTL.105 (10)', 11956, 'any task that a crew member performs'),
    at('Standby at 25 %, CS FTL.1.225 (b)(3)', 12185, 'of time spent on standby other than airport standby counts'),
  ], text: [
    'Duty is limited to 60 hours in any 7, 110 hours in any 14 and 190 hours in any 28 consecutive days. The 190 hours should be spread as evenly as practicable.',
    'Flight duty, training, office work for the operator, positioning, airport standby and post-flight duty count in full. Standby at home or in a hotel counts at 25 %, so 8 hours of it add 2 hours of duty.',
    'The periods move forward every day. The app counts in UTC days and splits a duty that runs past midnight between both days.',
  ] },
  dutyPeriod: { title: 'Duty period', sources: [
    at('Definition, ORO.FTL.105 (11)', 11956, 'a period which starts when a crew member'),
    at('Post-flight duty, ORO.FTL.210 (c)', 12085, 'Post-flight duty shall count as duty period'),
  ], text: [
    'It runs from report until you are free of all duties, including post-flight duty. It is therefore longer than the flight duty period, which ends at the last on-block.',
    'The duty period counts towards the 7, 14 and 28 day limits, and your next rest must be at least as long.',
    'Your operator sets the minimum post-flight time. You can change it under More > Defaults, Duty limits.',
  ] },
  standby: { title: 'Standby', sources: [
    at('Home or hotel, CS FTL.1.225 (b)', 12185, 'the maximum duration of standby other than airport standby'),
    at('Airport, CS FTL.1.225 (a)', 12185, 'If an assigned FDP starts during airport standby'),
    at('Airport standby as duty, ORO.FTL.225 (c)', 12101, 'airport standby shall count in full'),
  ], text: [
    'Standby at home or in a hotel lasts at most 16 hours and counts at 25 % as duty time. It ends when you report. Airport standby counts in full. Rest follows either one, even without a call.',
    'After call-out, the maximum FDP is reduced by standby time beyond 6 hours, or beyond 8 hours if the FDP is extended by in-flight rest. Example: standby from 08:00, report at 16:00. That is 8 hours, so the maximum FDP is 2 hours shorter.',
    'For airport standby the threshold is 4 hours, and standby and FDP together are limited to 16 hours.',
    'If standby starts between 23:00 and 07:00, the time in that window does not count towards the reduction until you are contacted. The app does not know the time of the call, so its value may be stricter than required.',
    'Standby and FDP together should not keep you awake for more than 18 hours. The app does not check this.',
  ] },
  fdp: { title: 'Maximum flight duty period', sources: [
    at('Acclimatised, ORO.FTL.205 (b)(1)', 12065, 'The maximum daily FDP without the use of extensions'),
    at('Unknown state, ORO.FTL.205 (b)(2)', 12065, 'The maximum daily FDP when crew members are in an unknown state of acclimatisation shall be'),
    at('Consecutive night duties, CS FTL.1.205 (a)(1)', 12157, 'When establishing the maximum FDP for consecutive night duties'),
    { label: 'When night duties are consecutive, EASA FAQ', url: 'https://www.easa.europa.eu/en/faq/47617' },
    at('Definition of acclimatised, ORO.FTL.105 (1)', 11956, 'a state in which a crew member'),
    at('Definition of FDP, ORO.FTL.105 (12)', 11956, 'a period that commences when a crew member'),
  ], text: [
    'The FDP runs from report to the last on-block. The maximum depends on the local time of report, the number of sectors and whether you are acclimatised.',
    'If you are acclimatised, up to 2 sectors allow 13:00 for a report between 06:00 and 13:29. Later reports allow less, from 12:45 at 13:30 down to 11:00 from 17:00 to 04:59. From 05:00 on it rises again from 12:00 to 12:45.',
    'From the third sector on, each one takes off 30 minutes, down to 9:00 at the lowest. Example: report at 07:00 with 4 sectors gives 13:00 less 2 × 0:30, so 12:00.',
    'You stay acclimatised as long as you are within 2 hours of the time zone your body is used to. Beyond that, the time zone you departed from applies for the first 48 hours.',
    'With a difference of less than 4 hours, local time applies after 48 hours. With a larger one, your state is first unknown: until 72 hours for up to 6 hours of difference, 96 for up to 9 and 120 for up to 12. The maximum is then 11:00 for up to 2 sectors, whatever the time of report.',
    'Consecutive night duties allow at most 4 sectors each. Two night duties are consecutive if only a normal rest lies between them. Another duty that is not a night duty, or an extended recovery rest, separates them. The app warns you if there are more sectors, but not while your acclimatisation is unknown.',
    'The app does not calculate the planned extension of up to 1 hour without in-flight rest, nor split duty.',
  ] },
  crew: { title: 'Augmented crew and in-flight rest', sources: [
    at('CS FTL.1.205 (c)', 12157, 'Extension of FDP due to in-flight rest'),
    at('Maximum FDP, CS FTL.1.205 (c)(2)', 12157, 'may be extended due to in-flight rest for flight crew'),
  ], text: [
    'Additional pilots allow a longer FDP because each pilot can sleep on board. How much longer depends on the number of pilots and the rest facility.',
    'With one additional pilot, the maximum FDP is 16:00 with a class 1, 15:00 with a class 2 and 14:00 with a class 3 rest facility. With two additional pilots, it is one hour more.',
    'Another hour is allowed for up to 2 sectors if one of them has more than 9 hours of continuous flight time. More than 3 sectors rule out the extension.',
    'Class 1 is a flat or nearly flat bunk, separate from the flight deck and cabin. Class 2 is a cabin seat that reclines at least 45°, separated from passengers by at least a curtain. Class 3 is a seat that reclines at least 40°, with a curtain and no passenger next to it.',
    'Each pilot needs at least 90 consecutive minutes of rest on board, and 2 consecutive hours if at the controls for landing. All of this time still counts as FDP.',
    'The rest afterwards is at least 14 hours or as long as the duty period, whichever is longer.',
  ] },
  rest: { title: 'Minimum rest', sources: [
    at('At home base, ORO.FTL.235 (a)', 12113, 'The minimum rest period provided before undertaking an FDP starting at home base'),
    at('Away from home base, ORO.FTL.235 (b)', 12113, 'The minimum rest period provided before undertaking an FDP starting away from home base'),
    at('Travel time, AMC1 ORO.FTL.235 (b)', 12121, 'The time allowed for physiological needs should be'),
  ], text: [
    'Rest is at least as long as the preceding duty period. At home base it is at least 12 hours, away from home base at least 10 hours. The longer value applies: after 13 hours of duty, you need 13 hours in both places.',
    'The time away from home base must include 8 hours of sleep opportunity, plus travel and 1 hour for meals and hygiene. If the hotel is more than 30 minutes away, rest grows by twice the excess. Example: 45 minutes of travel turn 10:00 into 10:30.',
    'If your operator provides suitable accommodation at home base, the rule for away from home base may apply there too. The app does not take this into account.',
    'Long flights across time zones and in-flight rest require more, at least 14 hours. The reason is then shown below the required rest.',
    'At home base, the rest between a late finish or night duty and an early start must include a local night. The app does not check this.',
  ] },
  recovery: { title: 'Recurrent extended recovery rest', sources: [
    at('ORO.FTL.235 (d)', 12113, 'The minimum recurrent extended recovery rest period shall be'),
    at('60 hours, CS FTL.1.235 (a)(2)', 12215, 'If a crew member performs 4 or more night duties'),
    at('Early and late type, ORO.FTL.105 (8)', 11956, 'roster which disrupts the sleep'),
    at('Night duty, ORO.FTL.105 (9)', 11956, 'a duty period encroaching any portion'),
  ], text: [
    'Daily rest does not fully make up for tiredness that builds up over several days. You therefore regularly need a rest of at least 36 hours that includes 2 local nights. A local night is 8 hours between 22:00 and 08:00.',
    'No more than 168 hours, or 7 days, may pass between the end of one and the start of the next. Example: if one ends on Monday at 08:00, the next must start by 08:00 on the following Monday.',
    'Twice every month, this rest must be at least 2 local days. A local day runs from 00:00 to 24:00 local time. The app counts a longer break once for every 2 days.',
    'After 4 or more night duties, early starts or late finishes between two of these rests, the second one must be at least 60 hours.',
    'A night duty touches 02:00 to 04:59. Early type: start from 05:00 to 05:59, finish from 23:00 to 01:59. Late type: start from 05:00 to 06:59, finish from 00:00 to 01:59.',
    'These times apply in the time zone you are acclimatised to. Duties with unknown acclimatisation are not counted, and each duty counts once.',
  ] },
  operator: { title: 'Values set by your operator', sources: [
    at('Report time, ORO.FTL.205 (a)', 12065, 'define reporting times appropriate to each individual operation'),
    at('Post-flight duty, ORO.FTL.210 (c)', 12085, 'Post-flight duty shall count as duty period'),
    at('Travel time, AMC1 ORO.FTL.235 (b)', 12121, 'The time allowed for physiological needs should be'),
    at('Early and late type, ORO.FTL.105 (8)', 11956, 'roster which disrupts the sleep'),
  ], text: [
    'EASA gives no fixed times for these. They are in your operations manual.',
    'Report before off-block applies only to flights without a report time. A report time from the calendar or your entry always comes first. An earlier report makes both the FDP and the duty period longer.',
    'Post-flight duty is added after the last on-block and counts as duty, not as FDP. It can also lengthen your next rest.',
    'Travel time to the accommodation matters above 30 minutes. The 10-hour minimum rest away from home base then grows by twice the excess.',
    'The type of disruptive schedule is set by the authority of your operator. It decides which duties count as early start or late finish for the 60-hour recovery rest.',
    'The standard values of 60 and 30 minutes for report and post-flight duty, and the early type, are assumptions of this app, not EASA values.',
  ] },
  timeZones: { title: 'Rest after time zone differences', sources: [
    at('At home base, CS FTL.1.235 (b)(3)(i)', 12215, 'At home base, if a rotation involves a'),
    at('Away from home base, CS FTL.1.235 (b)(3)(ii)', 12215, 'Away from home base, if an FDP involves a'),
    at('East and west, CS FTL.1.235 (b)(4)', 12215, 'transition, at least 3 local nights of rest'),
    at('Local night, ORO.FTL.105 (16)', 11956, 'a period of 8 hours falling between'),
  ], text: [
    'Your body clock needs time to adjust after a change of time zone. The extra rest applies from a time difference of 4 hours.',
    'Away from home base, rest after such an FDP is at least 14 hours or as long as the duty period, whichever is longer.',
    'Back at home base, you need 2 to 5 local nights. The number depends on the largest time difference and on the time from the first report until your return: under 48 hours, from 48, from 72 or from 96 hours.',
    'Up to 6 hours of difference: 2, 2, 3 or 3 nights. Up to 9 hours: 2, 3, 3 or 4 nights. Up to 12 hours: 2, 3, 4 or 5 nights. Example: 6 hours of difference and return after 60 hours require 2 local nights.',
    'Changing between eastward and westward rotations, each with a time difference of 4 hours or more, requires at least 3 local nights at home base.',
    'A local night is 8 hours between 22:00 and 08:00 local time. If your rest starts after midnight, that night does not count.',
  ] },
  discretion: { title: 'Commander’s discretion', sources: [
    at('ORO.FTL.205 (f)', 12065, 'The conditions to modify the limits on flight duty'),
    at('Report to the authority, ORO.FTL.205 (f)(5)', 12065, 'Where the increase of an FDP or reduction of a rest period exceeds'),
  ], text: [
    'If unforeseen circumstances arise at or after report, the commander may extend the maximum FDP by up to 2 hours, or 3 hours with an augmented crew. The rest afterwards may be reduced, but never below 10 hours.',
    'If even this is exceeded because of something unforeseen after take-off on the final sector, the flight may continue to the destination or alternate.',
    'It also works the other way: if severe fatigue is possible, the commander must shorten the FDP or lengthen the rest.',
    'The commander first consults all crew members on their alertness and reports every use to the operator. If the change exceeds 1 hour, the operator sends the report to the authority within 28 days.',
    'It cannot be used for planning.',
  ] },
  recency: { title: '90-day rule', sources: [
    at('Recent experience, FCL.060 (b)(1)', 10445, 'as PIC or co-pilot unless he or she has carried out', AIRCREW),
    at('Up to 120 days, FCL.060 (c)', 10445, 'In the case of commercial air transport, the 90-day period', AIRCREW),
  ], text: [
    'To carry passengers or fly commercially as PIC or co-pilot, you need at least 3 take-offs, approaches and landings as pilot flying in the preceding 90 days, in the same type or class or in a full flight simulator (FFS) for it. Flights as pilot monitoring do not count.',
    'Your roster does not show who will be pilot flying. The app therefore names flights that could count, not flights that will.',
    'In commercial air transport the 90 days may be extended to 120 days if you fly under the supervision of a type rating instructor or examiner. After that, a training flight with an instructor is required, in the aircraft or an FFS.',
    'The app counts in UTC days and treats the A320 family and all A330 variants as one type each. Other types are counted separately, also within a class such as single-engine piston.',
    'Not checked: the extra night landing for a PIC without an instrument rating, and the separate rule for cruise relief co-pilots.',
  ] },
} satisfies Record<string, Rule>
export type RuleKey = keyof typeof rules

function RuleDialog({ rule, onClose }: { rule: Rule; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  // Sonst springt der Fokus auf den ersten Link und lange Texte öffnen am Ende.
  useEffect(() => { dialog.current?.showModal(); heading.current?.focus() }, [])
  return (
    <dialog ref={dialog} className="sheet rule" aria-labelledby="rule-title" onClose={onClose}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div>
        <h2 id="rule-title" ref={heading} tabIndex={-1}>{rule.title}</h2>
        {rule.text.map(t => <p key={t}>{t}</p>)}
        <h3>Read the rule at EASA</h3>
        <ul>{rule.sources.map(x => <li key={x.label}><a href={x.url} target="_blank" rel="noreferrer">{x.label}</a></li>)}</ul>
        <p className="hint">This is a summary. The regulation and your operations manual apply.</p>
        <button type="button" className="wide" onClick={onClose}>Close</button>
      </div>
    </dialog>
  )
}

/** Kleines (i), das die Regel erklärt. */
export function RuleInfo({ rule }: { rule: RuleKey }) {
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" className="info" aria-label={`About: ${rules[rule].title}`} onClick={() => setOpen(true)}><span>i</span></button>
    {open && <RuleDialog rule={rules[rule]} onClose={() => setOpen(false)} />}
  </>
}
