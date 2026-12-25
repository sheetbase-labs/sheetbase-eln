import { describe, expect, it } from 'vitest'

import {
  HALF_HOURS,
  halfHourOf,
  readClockTime,
  showClockTime,
} from './clock-time'

describe('clock times', () => {
  it.each([
    ['9', '09:00'],
    ['930', '09:30'],
    ['1430', '14:30'],
    ['9.30', '09:30'],
    ['09:30', '09:30'],
    ['9:30pm', '21:30'],
    ['9:30 p.m.', '21:30'],
    ['12 am', '00:00'],
    ['12 pm', '12:00'],
  ])('reads %s as %s', (typed, time) => {
    expect(readClockTime(typed)).toBe(time)
  })

  it.each(['', 'noon', '24', '9:75', '13 pm', '0 am'])(
    'does not guess at "%s"',
    (typed) => {
      expect(readClockTime(typed)).toBeNull()
    },
  )

  it('writes a time on the clock the lab chose', () => {
    expect(showClockTime('21:30', '24h')).toBe('21:30')
    expect(showClockTime('21:30', '12h')).toBe('9:30 pm')
    expect(showClockTime('00:05:00', '12h')).toBe('12:05 am')
    expect(showClockTime('', '24h')).toBe('')
  })

  it('reads back every time it offers, on both clocks', () => {
    for (const time of HALF_HOURS) {
      expect(readClockTime(showClockTime(time, '24h'))).toBe(time)
      expect(readClockTime(showClockTime(time, '12h'))).toBe(time)
    }
  })

  it('finds the half hour a time falls in', () => {
    expect(['09:00', '09:29', '09:30', '23:59'].map(halfHourOf)).toEqual([
      '09:00',
      '09:00',
      '09:30',
      '23:30',
    ])
  })
})
