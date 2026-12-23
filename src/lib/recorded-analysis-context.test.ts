import { describe, expect, it } from 'vitest'

import { storedNumbersFor } from './recorded-analysis-context'
import type { RecordedAnalyses } from './recorded-analysis-context'

const none: RecordedAnalyses = { results: new Map(), failed: false }

describe('which numbers a block shows', () => {
  it('works them out live when nothing is stored for the page', () => {
    expect(storedNumbersFor(null, 'a')).toBeNull()
  })

  it('shows the stored numbers for a block the server records, and waits if they are not in yet', () => {
    expect(storedNumbersFor({ ...none, covers: new Set(['a']) }, 'a')).toEqual({
      recorded: undefined,
      failed: false,
    })
  })

  it('leaves blocks the server does not record, such as a chart, to work out live', () => {
    expect(
      storedNumbersFor({ ...none, covers: new Set(['a']) }, 'chart'),
    ).toBeNull()
    expect(
      storedNumbersFor({ ...none, covers: new Set(['a']) }, undefined),
    ).toBeNull()
  })

  it('covers every block when the page does not say which', () => {
    expect(storedNumbersFor(none, 'anything')).toEqual({
      recorded: undefined,
      failed: false,
    })
  })
})
