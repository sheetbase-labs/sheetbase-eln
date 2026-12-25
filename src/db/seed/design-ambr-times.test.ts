import { describe, expect, it } from 'vitest'

import { ambrRows } from './design'

describe('ambr seed rows', () => {
  it('writes every Time as a real HH:MM clock time', () => {
    const times = ambrRows().map((row) => String(row.time))

    expect(times.length).toBeGreaterThan(0)

    for (const time of times) {
      expect(time).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/)
    }
  })

  it('keeps the culture growing after the day-6 readings, with no drop back to the early line', () => {
    const rows = ambrRows()

    for (const vessel of ['V01', 'V02', 'V03', 'V04']) {
      const days = rows
        .filter((row) => row.vessel === vessel)
        .sort((a, b) => Number(a.day) - Number(b.day))

      for (let i = 6; i < days.length; i += 1) {
        expect(Number(days[i]?.vcd)).toBeGreaterThanOrEqual(
          Number(days[i - 1]?.vcd),
        )
      }
    }
  })
})
