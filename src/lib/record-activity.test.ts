import { describe, expect, it } from 'vitest'

import { mergeActivityRuns } from './record-activity'
import type { ActivityEntry } from './record-activity'

const entry = (id: string, title: string, actor = 'Gareth'): ActivityEntry => ({
  id,
  at: '2026-12-25T10:00:00Z',
  title,
  actor,
  when: '4h ago',
})

describe('mergeActivityRuns', () => {
  it('folds a repeat into one run that keeps every entry', () => {
    const runs = mergeActivityRuns([
      entry('a', 'Updated a project'),
      entry('b', 'Updated a project'),
      entry('c', 'Updated a project'),
      entry('d', 'Archived a record'),
    ])

    expect(runs).toHaveLength(2)
    expect(runs[0]?.entries.map((e) => e.id)).toEqual(['a', 'b', 'c'])
  })

  it('does not merge across people or an interruption', () => {
    const runs = mergeActivityRuns([
      entry('a', 'Updated a project'),
      entry('b', 'Updated a project', 'Priya'),
      entry('c', 'Updated a project'),
    ])

    expect(runs).toHaveLength(3)
  })
})
