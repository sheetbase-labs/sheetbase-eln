import { describe, expect, it } from 'vitest'

import { newSheetRowKey } from './sheet-row-key'

// The row-key shape the database accepts for rows typed into a sheet.
const ROW_KEY =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('newSheetRowKey', () => {
  it('makes keys the database accepts', () => {
    for (let index = 0; index < 50; index += 1) {
      expect(newSheetRowKey()).toMatch(ROW_KEY)
    }
  })

  it('sorts keys in the order they were made, even within one millisecond', () => {
    const keys = Array.from({ length: 300 }, () =>
      newSheetRowKey(1_800_000_000_000),
    )

    expect([...keys].sort()).toEqual(keys)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('keeps climbing when the clock steps back', () => {
    const first = newSheetRowKey(1_800_000_000_500)
    const second = newSheetRowKey(1_800_000_000_100)

    expect(second > first).toBe(true)
  })

  it('sorts later times after earlier ones', () => {
    const early = newSheetRowKey(1_800_000_001_000)
    const late = newSheetRowKey(1_800_000_002_000)

    expect(late > early).toBe(true)
  })
})
