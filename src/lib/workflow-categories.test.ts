import { afterEach, describe, expect, it } from 'vitest'

import { asRequestStatus, isOpenRequest, nextDecisions } from '#/lib/requests'
import { customFinish } from '#/lib/record-workflows'
import type { StoredWorkflow } from '#/lib/record-workflows'
import { reportStatus } from '#/lib/reports'
import {
  categoryOf,
  isCustomStatus,
  isReturnedStatus,
  resetWorkflowWords,
  setWorkflowWords,
  statusIsInAny,
  statusSetBy,
} from '#/lib/workflow-words'
import { listNextStep } from '#/components/experiments/list-next-step'

const BENCH: StoredWorkflow = {
  kind: 'experiment',
  record_workflow_statuses: [
    { key: 'to_plan', label: 'To plan', category: 'not_started', position: 0 },
    { key: 'at_bench', label: 'At the bench', category: 'active', position: 1 },
    {
      key: 'fixes',
      label: 'Fixes',
      category: 'active',
      position: 2,
      set_by: 'return',
    },
    {
      key: 'checking',
      label: 'Checking',
      category: 'in_review',
      position: 3,
      set_by: 'review',
    },
    {
      key: 'banked',
      label: 'Banked',
      category: 'done',
      position: 4,
      set_by: 'approval',
    },
  ],
}

const ASK: StoredWorkflow = {
  kind: 'sample_request',
  record_workflow_statuses: [
    { key: 'inbox', label: 'Inbox', category: 'not_started', position: 0 },
    { key: 'working', label: 'Working', category: 'active', position: 1 },
    { key: 'shipped', label: 'Shipped', category: 'done', position: 2 },
  ],
}

afterEach(() => resetWorkflowWords())

describe('a lab’s own experiment statuses', () => {
  it('read by category, and by what sets them', () => {
    setWorkflowWords([BENCH])

    expect(isCustomStatus('experiment', 'at_bench')).toBe(true)
    expect(isCustomStatus('experiment', 'in_progress')).toBe(false)
    expect(categoryOf('experiment', 'banked')).toBe('done')
    expect(statusSetBy('experiment', 'checking')).toBe('review')
    expect(isReturnedStatus('experiment', 'fixes')).toBe(true)
    expect(isReturnedStatus('experiment', 'at_bench')).toBe(false)
    expect(
      statusIsInAny('experiment', 'to_plan', ['not_started', 'active'], []),
    ).toBe(true)
    expect(statusIsInAny('experiment', 'banked', ['not_started'], [])).toBe(
      false,
    )
  })

  it('still read built-in words by key when the lab names no such status', () => {
    setWorkflowWords([BENCH])

    expect(isReturnedStatus('experiment', 'returned')).toBe(true)
    expect(statusIsInAny('report', 'draft', ['not_started'], ['draft'])).toBe(
      true,
    )
  })

  it('give the list a next move by category', () => {
    setWorkflowWords([BENCH])
    const row = { ownerId: 'me', reviewerId: 'rev', assigneeId: null }

    expect(listNextStep({ ...row, statusKey: 'to_plan' }, 'me')).toMatchObject({
      label: 'Start it',
      yours: true,
    })
    expect(listNextStep({ ...row, statusKey: 'at_bench' }, 'me')?.label).toBe(
      'Finish and submit',
    )
    expect(listNextStep({ ...row, statusKey: 'fixes' }, 'me')?.label).toBe(
      'Address feedback',
    )
    expect(listNextStep({ ...row, statusKey: 'checking' }, 'rev')?.yours).toBe(
      true,
    )
    expect(listNextStep({ ...row, statusKey: 'banked' }, 'me')).toBeNull()
  })
})

describe('customFinish', () => {
  const statuses = [
    {
      key: 'a',
      label: 'A',
      category: 'active',
      position: 0,
      isInitial: true,
      setBy: null,
    },
    {
      key: 'z',
      label: 'Z',
      category: 'done',
      position: 1,
      isInitial: false,
      setBy: null,
    },
  ] as const

  it('is null for the built-in workflow', () => {
    expect(
      customFinish({
        source: 'built_in',
        needsReview: false,
        statuses: [...statuses],
      }),
    ).toBeNull()
  })

  it('finishes straight to the first done status when no review is needed', () => {
    expect(
      customFinish({
        source: 'kind',
        needsReview: false,
        statuses: [...statuses],
      }),
    ).toEqual({ needsReview: false, finishStatus: 'z' })
  })

  it('leaves finishing to a review when one is needed', () => {
    expect(
      customFinish({
        source: 'kind',
        needsReview: true,
        statuses: [...statuses],
      }),
    ).toEqual({ needsReview: true, finishStatus: null })
  })
})

describe('reports in a lab’s own workflow', () => {
  it('ring and word a report by the lab’s status', () => {
    setWorkflowWords([{ ...ASK, kind: 'report' }])

    expect(reportStatus('working')).toEqual({
      tone: 'progress',
      label: 'Working',
    })
    expect(reportStatus('draft').label).toBe('Draft')
  })
})

describe('requests in a lab’s own workflow', () => {
  it('stay open until done, and offer the decisions their category allows', () => {
    setWorkflowWords([ASK])

    expect(isOpenRequest('inbox', 'sample_request')).toBe(true)
    expect(isOpenRequest('working', 'sample_request')).toBe(true)
    expect(isOpenRequest('shipped', 'sample_request')).toBe(false)
    expect(nextDecisions('inbox', 'sample_request')).toEqual([
      'accepted',
      'declined',
      'completed',
    ])
    expect(nextDecisions('working', 'sample_request')).toEqual([
      'completed',
      'declined',
    ])
    expect(nextDecisions('shipped', 'sample_request')).toEqual([])
  })

  it('keep the built-in words, and never lose an unknown status', () => {
    expect(isOpenRequest('requested')).toBe(true)
    expect(isOpenRequest('completed')).toBe(false)
    expect(asRequestStatus('inbox')).toBe('inbox')
    expect(asRequestStatus('')).toBe('requested')
  })
})
