import { describe, expect, it } from 'vitest'

import { withStoredName } from './connector-secret-names'

const NOW = new Date('2026-12-25T01:00:00Z')

describe('the names a connector holds after a write', () => {
  it('adds a stored name to an empty or missing list', () => {
    expect(withStoredName(undefined, 'api_key', NOW)).toEqual([
      { secretName: 'api_key', updatedAt: NOW.toISOString() },
    ])
    expect(withStoredName([], 'api_key', NOW)).toHaveLength(1)
  })

  it('keeps the others in name order and renews the time of a rotated one', () => {
    const before = [
      { secretName: 'zeta', updatedAt: '2026-12-24T00:00:00.000Z' },
      { secretName: 'api_key', updatedAt: '2026-12-24T00:00:00.000Z' },
    ]

    const after = withStoredName(before, 'api_key', NOW)

    expect(after.map((entry) => entry.secretName)).toEqual(['api_key', 'zeta'])

    expect(after[0]?.updatedAt).toBe(NOW.toISOString())
    expect(after[1]?.updatedAt).toBe('2026-12-24T00:00:00.000Z')
  })
})
