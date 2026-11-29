import { describe, expect, it } from 'vitest'

import { homeRecentChange } from './-home-columns'

describe('homeRecentChange', () => {
  const at = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString()

  it('says what the person did and when in one phrase', () => {
    expect(homeRecentChange({ signal: 'viewed', lastActivityAt: at })).toMatch(
      /^Viewed \S/,
    )
    expect(homeRecentChange({ signal: 'edited', lastActivityAt: at })).toMatch(
      /^Edited \S/,
    )
    expect(
      homeRecentChange({ signal: 'reviewed', lastActivityAt: at }),
    ).toMatch(/^Submitted \S/)
  })
})
