import { expect, test } from 'vitest'
import { nextExpiry, proposeUpdates } from '../src/checks'
import { looksLikeFstd, type Expiry } from '../src/model'
import { readTime } from '../src/TimeInput'

const rating = (name: string, expires: string): Expiry => ({ id: name, updatedAt: '', kind: 'rating', name, expires, remind: 90 })

test('LPC: in den letzten 3 Monaten ab altem Ablauf, sonst ab Check, immer bis Monatsende', () => {
  expect(nextExpiry('lpc', '2027-01-12', '2027-03-31')).toEqual({ expires: '2028-03-31', basis: 'expiry' })
  expect(nextExpiry('lpc', '2026-12-31', '2027-03-31').basis).toBe('expiry')
  expect(nextExpiry('lpc', '2026-12-30', '2027-03-31')).toEqual({ expires: '2027-12-31', basis: 'check' })
  expect(nextExpiry('lpc', '2027-04-01', '2027-03-31')).toEqual({ expires: '2028-04-30', basis: 'renewal' })
  expect(nextExpiry('lpc', '2027-02-28', '2027-02-28').expires).toBe('2028-02-29')
})

test('OPC: 6 Kalendermonate', () => {
  expect(nextExpiry('opc', '2027-01-12')).toEqual({ expires: '2027-07-31', basis: 'check' })
  expect(nextExpiry('opc', '2027-01-12', '2027-02-28')).toEqual({ expires: '2027-08-31', basis: 'expiry' })
})

test('Vorschläge treffen passende Nachweise und verkürzen nichts', () => {
  const list = [rating('A330', '2027-03-31'), rating('SEP', '2027-05-31'), rating('OPC', '2027-01-31')]
  expect(proposeUpdates('lpc', '2027-01-12', 'A339', list).map(u => [u.expiry.name, u.apply, u.isNew]))
    .toEqual([['A330', true, false], ['SEP', false, false], ['IR', false, true]])
  expect(proposeUpdates('opc', '2027-01-12', 'A339', list).map(u => [u.expiry.name, u.expires])).toEqual([['OPC', '2027-07-31']])
  expect(proposeUpdates('lpc', '2024-01-12', 'A339', [rating('A330/IR', '2027-03-31')]).map(u => u.apply)).toEqual([false])
  expect(proposeUpdates('opc', '2027-01-12', 'A339', []).map(u => [u.expiry.name, u.isNew])).toEqual([['OPC', true]])
})

test('Uhrzeit mit 24 Stunden, auch ohne Doppelpunkt', () => {
  expect(['0955', '955', '9:55', '18.50', '00:00'].map(readTime)).toEqual(['09:55', '09:55', '09:55', '18:50', '00:00'])
  expect(['2400', '12:60', '9', 'x', ''].map(readTime)).toEqual(['', '', '', '', ''])
})

test('Simulator auch ohne Bindestriche', () => {
  expect(looksLikeFstd('DE1A123')).toBe(true)
  expect(looksLikeFstd('de-1a-123')).toBe(true)
})
