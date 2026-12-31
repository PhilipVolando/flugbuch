import { useEffect, useRef, useState } from 'react'

const ORO = 'https://www.easa.europa.eu/en/document-library/easy-access-rules/online-publications/easy-access-rules-air-operations?page=33'
const CS = 'https://www.easa.europa.eu/et/downloads/16775/en'

interface Rule { title: string; text: string[]; source: string; url: string }
const rules = {
  flightTime: { title: 'Flight time limits', source: 'ORO.FTL.210 (b)', url: ORO, text: [
    'Block time as operating crew is limited to 100 hours in any 28 consecutive days, 900 hours in a calendar year and 1000 hours in any 12 consecutive calendar months.',
  ] },
  dutyTime: { title: 'Duty time limits', source: 'ORO.FTL.210 (a)', url: ORO, text: [
    'Duty is limited to 60 hours in 7, 110 hours in 14 and 190 hours in 28 consecutive days. The hours should be spread as evenly as practicable.',
    'Flight duty, training, office work for the operator, positioning and post-flight duty count in full. Standby at home or in a hotel counts at 25 %.',
  ] },
  dutyPeriod: { title: 'Duty period', source: 'ORO.FTL.105 and 210 (c)', url: ORO, text: [
    'It runs from report until you are free of all duties, including post-flight duty. Your operator sets the minimum post-flight time. You can change it under More > Defaults, Duty limits.',
  ] },
  standby: { title: 'Standby', source: 'ORO.FTL.225, CS FTL.1.225', url: CS, text: [
    'Standby at home or in a hotel lasts at most 16 hours and counts at 25 % as duty time. Airport standby counts in full.',
    'After call-out, the maximum FDP is reduced by standby time beyond 6 hours, or beyond 8 hours if the FDP is extended by in-flight rest. For airport standby the threshold is 4 hours, and standby and FDP together are limited to 16 hours.',
    'Standby between 23:00 and 07:00 does not count towards this reduction until you are contacted. The app does not know the time of the call, so its value may be stricter than required.',
  ] },
  fdp: { title: 'Maximum flight duty period', source: 'ORO.FTL.205 (b), ORO.FTL.105', url: ORO, text: [
    'The FDP runs from report to the last on-block. The maximum depends on the local time of report, the number of sectors and whether you are acclimatised.',
    'If you are acclimatised, it is 13:00 for a report between 06:00 and 13:29 and falls to 11:00 for reports from 17:00 to 04:59. From the third sector on, each one takes off 30 minutes, down to 9:00 at the lowest.',
    'You count as acclimatised to your departure time zone during the first 48 hours. After that your state is unknown for a while, longer for larger time differences, and the maximum is 11:00 for up to 2 sectors. Then local time applies.',
  ] },
  crew: { title: 'Augmented crew and in-flight rest', source: 'CS FTL.1.205 (c)', url: CS, text: [
    'With one additional pilot, the maximum FDP is 16:00 with a class 1, 15:00 with a class 2 and 14:00 with a class 3 rest facility. With two additional pilots, it is one hour more.',
    'Another hour is allowed for up to 2 sectors if one of them has more than 9 hours of continuous flight time. More than 3 sectors rule out the extension.',
    'Class 1 is a bunk or flat bed in a separate area. Class 2 is a seat that reclines at least 45°, separated from passengers by a curtain. Class 3 is a seat that reclines at least 40°, with a curtain and no passenger next to it.',
    'Each pilot needs at least 90 consecutive minutes of rest on board, and 2 consecutive hours if at the controls for landing. The rest afterwards is at least 14 hours or as long as the duty period.',
  ] },
  rest: { title: 'Minimum rest', source: 'ORO.FTL.235 (a) and (b)', url: ORO, text: [
    'Rest is at least as long as the preceding duty period. At home base it is at least 12 hours, away from home base at least 10 hours, including 8 hours of sleep opportunity.',
    'Long flights across time zones and in-flight rest require more.',
  ] },
  recovery: { title: 'Recurrent extended recovery rest', source: 'ORO.FTL.235 (d)', url: ORO, text: [
    'To recover from cumulative fatigue, you regularly need a rest of at least 36 hours that includes 2 local nights. No more than 168 hours may pass between the end of one and the start of the next.',
    'Twice every month, this rest must be at least 2 local days. A local day runs from 00:00 to 24:00 local time. The app counts a longer break once for every 2 days.',
    'After 4 or more night duties, early starts or late finishes between two of these rests, the second one must be at least 60 hours (CS FTL.1.235 (a)).',
    'A night duty touches 02:00 to 04:59. Early type: start from 05:00 to 05:59, finish from 23:00 to 01:59. Late type: start from 05:00 to 06:59, finish from 00:00 to 01:59. The times apply in the time zone you are acclimatised to. Duties with unknown acclimatisation are not counted, and each duty counts once.',
  ] },
  operator: { title: 'Values set by your operator', source: 'ORO.FTL.105 (8), 205 (a), 210 (c) and 235 (b)', url: ORO, text: [
    'EASA gives no fixed times for these. They are in your operations manual.',
    'Report before off-block applies only to flights without a report time. A report time from the calendar or your entry always comes first.',
    'Post-flight duty is added after the last on-block and counts as duty, not as FDP.',
    'Travel time to the accommodation matters above 30 minutes. According to EASA guidance, the 10-hour minimum rest away from home base then grows by twice the excess.',
    'The type of disruptive schedule is set by the authority of your operator. It decides which duties count as early start or late finish for the 60-hour recovery rest.',
    'The standard values of 60 and 30 minutes for report and post-flight duty, and the early type, are assumptions of this app, not EASA values.',
  ] },
  timeZones: { title: 'Rest after time zone differences', source: 'CS FTL.1.235 (b)', url: CS, text: [
    'Away from home base, rest is at least 14 hours after an FDP with a time difference of 4 hours or more.',
    'Back at home base, you need 2 to 5 local nights. The number depends on the largest time difference and on the time from the first report until your return. 4 to 6 hours: 2 nights, or 3 from 72 hours on. Up to 9 hours: 2, 3, 3 or 4 nights. Up to 12 hours: 2, 3, 4 or 5 nights.',
    'Changing between eastward and westward rotations, each with a time difference of 4 hours or more, requires at least 3 local nights at home base.',
    'A local night is 8 hours between 22:00 and 08:00 local time.',
  ] },
  discretion: { title: 'Commander’s discretion', source: 'ORO.FTL.205 (f)', url: ORO, text: [
    'If unforeseen circumstances arise at or after report, the commander may extend the maximum FDP by up to 2 hours, or 3 hours with an augmented crew. The rest afterwards may be reduced, but never below 10 hours.',
    'The commander first consults all crew members on their alertness and reports to the operator. If the change exceeds 1 hour, the operator sends the report to the authority within 28 days.',
    'It cannot be used for planning.',
  ] },
} satisfies Record<string, Rule>
export type RuleKey = keyof typeof rules

function RuleDialog({ rule, onClose }: { rule: Rule; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  return (
    <dialog ref={dialog} className="sheet rule" aria-labelledby="rule-title" onClose={onClose}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div>
        <h2 id="rule-title">{rule.title}</h2>
        {rule.text.map(t => <p key={t}>{t}</p>)}
        <p className="hint">Summary of <a href={rule.url} target="_blank" rel="noreferrer">{rule.source}</a>. The regulation and your operations manual apply.</p>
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
