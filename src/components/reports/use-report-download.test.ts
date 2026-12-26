import { describe, expect, it } from 'vitest'

import { currentCopy } from './use-report-download'

const copy = (generatedAt: string) => ({
  id: 'g1',
  reportVersion: 1,
  outputFormat: 'html',
  checksum: 'abc',
  sizeBytes: 1,
  actorUserId: 'u1',
  generatedAt,
})

describe('currentCopy', () => {
  const report = { updatedAt: '2026-12-26T09:00:00Z' }

  it('uses the saved copy again until the report changes', () => {
    const saved = copy('2026-12-26T09:00:05Z')

    expect(currentCopy(report, [saved])).toBe(saved)
    expect(currentCopy(report, [copy('2026-12-26T08:59:00Z')])).toBeUndefined()
    expect(currentCopy(report, [])).toBeUndefined()
  })
})
