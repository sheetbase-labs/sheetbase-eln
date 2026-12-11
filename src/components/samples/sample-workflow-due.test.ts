import { afterEach, describe, expect, it, vi } from 'vitest'

import { dueSummary } from './sample-workflow-due'

afterEach(() => vi.useRealTimers())

describe('dueSummary', () => {
  it('counts whole days to the due date', () => {
    expect(
      dueSummary('2026-12-14T09:00:00Z', Date.parse('2026-12-11T09:00:00Z')),
    ).toEqual({ text: 'Due in 3 days', tone: 'ok' })
  })

  it('says overdue and no due date plainly', () => {
    const now = Date.parse('2026-12-11T09:00:00Z')

    expect(dueSummary('2026-12-09T09:00:00Z', now).text).toBe('2 days overdue')
    expect(dueSummary(null, now).text).toBe('No due date')
  })
})
