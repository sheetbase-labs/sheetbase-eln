import { describe, expect, it, vi } from 'vitest'

import {
  boardGroups,
  isExperimentStart,
  moveBlock,
  moveNeedsReason,
  moveRecordNow,
} from './record-board'
import type { BoardColumn } from './record-board'
import type { RecordWorkflow, WorkflowStatus } from './record-workflows'

const status = (
  key: string,
  category: WorkflowStatus['category'],
  setBy: WorkflowStatus['setBy'] = null,
  position = 0,
): WorkflowStatus => ({
  key,
  label: key,
  category,
  position,
  isInitial: false,
  setBy,
})

const lab: Pick<
  RecordWorkflow,
  'source' | 'needsReview' | 'reasonWhenBackwards' | 'statuses'
> = {
  source: 'kind',
  needsReview: true,
  reasonWhenBackwards: true,
  statuses: [
    status('backlog', 'not_started', null, 0),
    status('doing', 'active', null, 1),
    status('checking', 'in_review', 'review', 2),
    status('shipped', 'done', null, 3),
    status('dropped', 'cancelled', null, 4),
  ],
}

const builtIn = { ...lab, source: 'built_in' as const, needsReview: false }

const col = (s: WorkflowStatus, inWorkflow = true): BoardColumn => ({
  status: s,
  inWorkflow,
})

const named = (key: string) =>
  col(lab.statuses.find((s) => s.key === key) ?? status(key, 'active'))

describe('boardGroups', () => {
  it('groups the statuses by category in order and drops empty categories', () => {
    const groups = boardGroups(
      { statuses: [...lab.statuses].reverse() },
      'report',
      [],
    )

    expect(groups.map((g) => g.category)).toEqual([
      'not_started',
      'active',
      'in_review',
      'done',
      'cancelled',
    ])
    expect(groups.flatMap((g) => g.columns.map((c) => c.status.key))).toEqual([
      'backlog',
      'doing',
      'checking',
      'shipped',
      'dropped',
    ])
    expect(
      boardGroups({ statuses: [status('a', 'active')] }, 'report', []).map(
        (g) => g.category,
      ),
    ).toEqual(['active'])
  })

  it('keeps a column for a status the workflow no longer names, read as its meaning says', () => {
    const groups = boardGroups(lab, 'report', ['doing', 'approved', 'weird'])
    const loose = groups.flatMap((g) => g.columns).filter((c) => !c.inWorkflow)

    expect(loose.map((c) => [c.status.key, c.status.category])).toEqual([
      ['weird', 'active'],
      ['approved', 'done'],
    ])
    expect(groups.find((g) => g.category === 'done')?.columns).toHaveLength(2)
  })
})

describe('moveBlock', () => {
  it('lets a lab’s own workflow move between plain statuses', () => {
    expect(moveBlock(lab, 'report', 'backlog', named('doing'))).toBeNull()
    expect(moveBlock(lab, 'report', 'shipped', named('doing'))).toBeNull()
  })

  it('sends a drop on a status a review sets, or onto done when review is needed, to the review', () => {
    expect(moveBlock(lab, 'report', 'doing', named('checking'))).toEqual({
      reason: 'review',
      sendsForReview: true,
    })
    expect(moveBlock(lab, 'report', 'doing', named('shipped'))).toEqual({
      reason: 'review',
      sendsForReview: true,
    })
    // Already in review: nothing to send, the reviewer decides.
    expect(moveBlock(lab, 'report', 'checking', named('shipped'))).toEqual({
      reason: 'review',
      sendsForReview: false,
    })
  })

  it('refuses a return and a signature', () => {
    expect(
      moveBlock(
        lab,
        'report',
        'doing',
        col(status('back', 'active', 'return')),
      ),
    ).toEqual({ reason: 'return' })
    expect(
      moveBlock(
        lab,
        'report',
        'doing',
        col(status('signed', 'done', 'signature')),
      ),
    ).toEqual({ reason: 'signature' })
  })

  it('keeps a built-in experiment to the moves it has always had, and lets draft start', () => {
    const exp = [
      status('draft', 'not_started'),
      status('in_progress', 'active'),
      status('on_hold', 'active'),
      status('completed', 'done'),
    ]

    const flow = { ...builtIn, statuses: exp }
    const to = (key: string) => col(exp.find((s) => s.key === key)!)

    expect(
      moveBlock(flow, 'experiment', 'in_progress', to('on_hold')),
    ).toBeNull()
    expect(moveBlock(flow, 'experiment', 'draft', to('in_progress'))).toBeNull()
    expect(moveBlock(flow, 'experiment', 'draft', to('completed'))).toEqual({
      reason: 'not_allowed',
    })
    expect(moveBlock(flow, 'experiment', 'on_hold', to('completed'))).toEqual({
      reason: 'not_allowed',
    })
  })

  it('refuses a status the workflow no longer names', () => {
    expect(
      moveBlock(lab, 'report', 'doing', col(status('old', 'active'), false)),
    ).toEqual({ reason: 'unknown_status' })
  })
})

describe('moveNeedsReason', () => {
  it('asks why when a lab workflow says to and the move goes back', () => {
    expect(
      moveNeedsReason(lab, 'report', 'shipped', named('doing').status),
    ).toBe(true)
    expect(
      moveNeedsReason(lab, 'report', 'doing', named('shipped').status),
    ).toBe(false)
    expect(
      moveNeedsReason(
        { ...lab, reasonWhenBackwards: false },
        'report',
        'shipped',
        named('doing').status,
      ),
    ).toBe(false)
  })

  it('asks an experiment’s own moves why once it has started, but not its start', () => {
    const flow = {
      ...builtIn,
      reasonWhenBackwards: true,
      statuses: [
        status('draft', 'not_started'),
        status('in_progress', 'active'),
        status('on_hold', 'active'),
      ],
    }

    expect(
      moveNeedsReason(
        flow,
        'experiment',
        'in_progress',
        status('on_hold', 'active'),
      ),
    ).toBe(true)
    expect(
      moveNeedsReason(
        flow,
        'experiment',
        'draft',
        status('in_progress', 'active'),
      ),
    ).toBe(false)
  })
})

describe('isExperimentStart', () => {
  it('is only a built-in experiment leaving draft for in progress', () => {
    expect(
      isExperimentStart(builtIn, 'experiment', 'draft', 'in_progress'),
    ).toBe(true)
    expect(isExperimentStart(lab, 'experiment', 'draft', 'in_progress')).toBe(
      false,
    )
    expect(isExperimentStart(builtIn, 'report', 'draft', 'in_progress')).toBe(
      false,
    )
  })
})

describe('moveRecordNow', () => {
  it('moves on the record’s newest version and trims the reason', async () => {
    const rpc = vi.fn().mockResolvedValue(null)
    const list = vi.fn().mockResolvedValue([{ metadata_version: 7 }])

    await moveRecordNow(
      { list, rpc },
      { recordId: 'r1', status: 'doing', reason: ' why ' },
    )

    expect(rpc).toHaveBeenCalledWith('move_record', {
      p_record_id: 'r1',
      p_to_status: 'doing',
      p_expected_metadata_version: 7,
      p_reason: 'why',
    })
  })

  it('starts an experiment instead of moving it', async () => {
    const rpc = vi.fn().mockResolvedValue(null)
    const list = vi.fn().mockResolvedValue([{ metadata_version: 3 }])

    await moveRecordNow(
      { list, rpc },
      { recordId: 'r1', status: 'in_progress', start: true },
    )

    expect(rpc).toHaveBeenCalledWith(
      'start_experiment',
      expect.objectContaining({
        p_record_id: 'r1',
        p_expected_metadata_version: 3,
      }),
    )
  })

  it('says so when the record is gone', async () => {
    await expect(
      moveRecordNow(
        { list: vi.fn().mockResolvedValue([]), rpc: vi.fn() },
        { recordId: 'r1', status: 'x' },
      ),
    ).rejects.toThrow(/not available/)
  })
})
