import { describe, expect, it } from 'vitest'

import type { InboxPage, WorkItem } from './data'
import { withItemsSeen } from './mark-seen'
import { itemKey } from './predicate'

const item = (id: string, kind: WorkItem['kind']): WorkItem => ({
  kind,
  recordId: id,
  identifier: id,
  title: id,
  state: 'needs_action',
  projectId: null,
  reason: '',
  dueAt: null,
  createdAt: '2026-12-24T00:00:00Z',
})

const page = (items: WorkItem[]): InboxPage => ({
  items,
  total: 5,
  offset: 0,
  tabs: { 'needs-action': 5, 'done-today': 1 },
  types: { reviews: 3, data: 2 },
})

describe('withItemsSeen', () => {
  it('takes the items out and moves the counts', () => {
    const a = item('a', 'review_requested')
    const b = item('b', 'data_issue')
    const c = item('c', 'review_requested')

    const out = withItemsSeen(
      { pages: [page([a, b, c])], pageParams: [0] },
      new Set([itemKey(a), itemKey(b)]),
    )

    const [first] = out.pages
    expect(first.items).toEqual([c])
    expect(first.total).toBe(3)
    expect(first.tabs).toEqual({ 'needs-action': 3, 'done-today': 3 })
    expect(first.types).toEqual({ reviews: 2, data: 1 })
  })

  it('leaves the data alone when nothing matches', () => {
    const data = { pages: [page([item('a', 'run_failed')])], pageParams: [0] }
    expect(withItemsSeen(data, new Set(['nope']))).toBe(data)
  })
})
