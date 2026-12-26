import { afterEach, describe, expect, it, vi } from 'vitest'

import { asShown, monthShown } from './design-dates'

const later = new Date('2026-12-26T12:00:00Z')

afterEach(() => vi.unstubAllEnvs())

describe('dates written inside demo text', () => {
  it('move with the clock sweep', () => {
    vi.stubEnv('SHEETBASE_NOW', '')
    expect(asShown('TB-02_turbidity_2026-09-24.csv', later)).toBe(
      'TB-02_turbidity_2026-12-25.csv',
    )
    expect(asShown('Results expected 29 Sep.', later)).toBe(
      'Results expected 30 Dec.',
    )
    expect(monthShown('2026-08-31', later)).toBe('December')
  })

  it('stay put when the clock is pinned', () => {
    vi.stubEnv('SHEETBASE_NOW', '2026-09-25T08:40:00Z')
    expect(asShown('harvested 20 Sep', later)).toBe('harvested 20 Sep')
    expect(monthShown('2026-08-31', later)).toBe('August')
  })
})
