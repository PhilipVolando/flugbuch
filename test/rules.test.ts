import { expect, test } from 'vitest'
import { fdpMark, fdpTable } from '../src/RuleInfo'
import type { Duty } from '../src/limits'

test('Tabelle der höchsten FDP wie bei EASA, ORO.FTL.205 (b)', () => {
  // Abgeschrieben aus den Easy Access Rules, Revision 24: Tabelle 2, darunter Tabelle 3.
  expect(fdpTable.rows.map(r => r.join(' '))).toEqual([
    '06:00–13:29 13:00 12:30 12:00 11:30 11:00 10:30 10:00 9:30 9:00',
    '13:30–13:59 12:45 12:15 11:45 11:15 10:45 10:15 9:45 9:15 9:00',
    '14:00–14:29 12:30 12:00 11:30 11:00 10:30 10:00 9:30 9:00 9:00',
    '14:30–14:59 12:15 11:45 11:15 10:45 10:15 9:45 9:15 9:00 9:00',
    '15:00–15:29 12:00 11:30 11:00 10:30 10:00 9:30 9:00 9:00 9:00',
    '15:30–15:59 11:45 11:15 10:45 10:15 9:45 9:15 9:00 9:00 9:00',
    '16:00–16:29 11:30 11:00 10:30 10:00 9:30 9:00 9:00 9:00 9:00',
    '16:30–16:59 11:15 10:45 10:15 9:45 9:15 9:00 9:00 9:00 9:00',
    '17:00–04:59 11:00 10:30 10:00 9:30 9:00 9:00 9:00 9:00 9:00',
    '05:00–05:14 12:00 11:30 11:00 10:30 10:00 9:30 9:00 9:00 9:00',
    '05:15–05:29 12:15 11:45 11:15 10:45 10:15 9:45 9:15 9:00 9:00',
    '05:30–05:44 12:30 12:00 11:30 11:00 10:30 10:00 9:30 9:00 9:00',
    '05:45–05:59 12:45 12:15 11:45 11:15 10:45 10:15 9:45 9:15 9:00',
    'Unknown state 11:00 10:30 10:00 9:30 9:00 9:00 9:00 – –',
  ])
})

test('Markiertes Feld passt zur berechneten höchsten FDP', () => {
  const duty = (reportLocal: number, sectors: number, maxFdp: number, extra: Partial<Duty> = {}) =>
    ({ reportLocal, maxFdp, acclimatised: 'B', flights: Array(sectors).fill({}), ...extra }) as Duty
  const cell = (d: Duty) => { const m = fdpMark(d)!; return [fdpTable.rows[m.row][0], fdpTable.head[m.column + 1], fdpTable.rows[m.row][m.column + 1]] }
  expect(cell(duty(360, 1, 780))).toEqual(['06:00–13:29', '1–2', '13:00'])
  expect(cell(duty(809, 3, 750))).toEqual(['06:00–13:29', '3', '12:30'])
  expect(cell(duty(0, 4, 600))).toEqual(['17:00–04:59', '4', '10:00'])
  expect(cell(duty(359, 12, 540))).toEqual(['05:45–05:59', '10', '9:00'])
  expect(cell(duty(600, 2, 660, { acclimatised: 'X' }))).toEqual(['Unknown state', '1–2', '11:00'])
  expect(fdpMark(duty(615, 1, 960, { inFlightRest: true }))!.note)
    .toBe('This duty: report 10:15 in that time zone, 1 sector. With in-flight rest, the maximum is 16:00 instead of 13:00.')
  expect(fdpMark(duty(615, 1, 780))!.note).toBe('This duty: report 10:15 in that time zone, 1 sector.')
  expect(fdpMark({ ...duty(0, 1, 0), maxFdp: undefined })).toBeUndefined()
})
