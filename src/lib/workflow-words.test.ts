import { afterEach, describe, expect, it } from 'vitest'

import { groupStatuses, movesBackwards } from '#/lib/record-workflows'
import type { RecordWorkflow, StoredWorkflow } from '#/lib/record-workflows'
import { statusTone, statusWord } from '#/lib/status-words'
import {
  customStatusCategory,
  resetWorkflowWords,
  setWorkflowWords,
  statusIsIn,
} from '#/lib/workflow-words'

const KANBAN: StoredWorkflow = {
  kind: 'report',
  record_workflow_statuses: [
    { key: 'backlog', label: 'Backlog', category: 'not_started', position: 0 },
    { key: 'doing', label: 'Doing now', category: 'active', position: 1 },
    { key: 'shipped', label: 'Shipped', category: 'done', position: 2 },
  ],
}

afterEach(() => resetWorkflowWords())

describe('a lab’s own status words', () => {
  it('leaves the built-in words and rings alone until a lab writes its own', () => {
    expect(statusWord('in_progress', 'experiment')).toBe('In progress')
    expect(statusTone('approved', 'experiment')).toBe('ok')
    expect(statusIsIn('experiment', 'approved', 'done', ['approved'])).toBe(
      true,
    )
    expect(statusIsIn('experiment', 'completed', 'done', ['approved'])).toBe(
      false,
    )
  })

  it('words and rings a status the way the lab does, for its kind only', () => {
    setWorkflowWords([KANBAN])

    expect(statusWord('doing', 'report')).toBe('Doing now')
    expect(statusTone('doing', 'report')).toBe('progress')
    expect(statusTone('shipped', 'report')).toBe('ok')
    expect(statusWord('in_progress', 'experiment')).toBe('In progress')
    expect(statusWord('doing')).toBe('Doing')
  })

  it('decides by category once a lab has a workflow for the kind', () => {
    setWorkflowWords([KANBAN])

    expect(customStatusCategory('shipped', 'report')).toBe('done')
    expect(statusIsIn('report', 'shipped', 'done', ['approved'])).toBe(true)
    // A status the workflow no longer names keeps its built-in meaning.
    expect(statusIsIn('report', 'approved', 'done', ['approved'])).toBe(true)
    expect(statusIsIn('report', 'doing', 'done', ['approved'])).toBe(false)
  })

  it('follows the workspace default for kinds without their own workflow', () => {
    setWorkflowWords([{ ...KANBAN, kind: null }])

    expect(statusWord('doing', 'experiment')).toBe('Doing now')
  })
})

describe('moving between categories', () => {
  it('goes back only to an earlier category', () => {
    expect(movesBackwards('done', 'active')).toBe(true)
    expect(movesBackwards('in_review', 'not_started')).toBe(true)
    expect(movesBackwards('active', 'done')).toBe(false)
    expect(movesBackwards('done', 'cancelled')).toBe(false)
    expect(movesBackwards(null, 'active')).toBe(false)
  })

  it('groups statuses by category in order', () => {
    const groups = groupStatuses({
      statuses: [
        {
          key: 'b',
          label: 'B',
          category: 'done',
          position: 3,
          isInitial: false,
          setBy: null,
        },
        {
          key: 'a',
          label: 'A',
          category: 'not_started',
          position: 0,
          isInitial: true,
          setBy: null,
        },
        {
          key: 'c',
          label: 'C',
          category: 'active',
          position: 2,
          isInitial: false,
          setBy: null,
        },
        {
          key: 'd',
          label: 'D',
          category: 'active',
          position: 1,
          isInitial: false,
          setBy: null,
        },
      ],
    } satisfies Pick<RecordWorkflow, 'statuses'>)

    expect(groups.map((g) => g.category)).toEqual([
      'not_started',
      'active',
      'done',
    ])
    expect(groups[1].statuses.map((s) => s.key)).toEqual(['d', 'c'])
  })
})
