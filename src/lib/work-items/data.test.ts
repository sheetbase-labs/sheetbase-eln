import { describe, expect, it } from 'vitest'

import {
  countByKind,
  dueLabel,
  readableReason,
  fetchWorkItems,
  groupWorkItems,
  toWorkItem,
} from './data'
import { createDataClient } from '../data-client'
import type { WorkItem, WorkItemWire } from './data'

function wire(overrides: Partial<WorkItemWire> = {}): WorkItemWire {
  return {
    kind: 'review_requested',
    record_id: 'r1',
    identifier: 'EXP-0142',
    title: 'Depth filter screening',
    project_id: 'p1',
    reason: 'Review requested',
    due_at: null,
    state: 'needs_action',
    created_at: '2026-09-25T08:40:00Z',
    ...overrides,
  }
}

const NOW = new Date('2026-09-25T09:40:00+01:00')

describe('toWorkItem', () => {
  it('maps the wire row and derives overdue from the due date', () => {
    const mapped = toWorkItem(
      wire({ due_at: '2026-09-20T09:40:00+01:00', state: 'needs_action' }),
      NOW,
    )

    expect(mapped.kind).toBe('review_requested')
    expect(mapped.state).toBe('overdue')
    expect(mapped.title).toBe('Depth filter screening')
  })

  it('keeps a future due date as needs action', () => {
    const mapped = toWorkItem(
      wire({ due_at: '2026-10-01T09:40:00+01:00' }),
      NOW,
    )

    expect(mapped.state).toBe('needs_action')
  })

  it('reads an item that gives no reason, such as a task a pipeline left', () => {
    expect(toWorkItem(wire({ reason: null })).reason).toBe('')
  })

  it('falls back to the identifier when there is no title', () => {
    const mapped = toWorkItem(wire({ title: null }), NOW)
    expect(mapped.title).toBe('EXP-0142')
  })

  it('keeps requested witness work actionable and targets its frozen revision', () => {
    const witnessWork = toWorkItem(
      wire({
        kind: 'witness_requested',
        record_id: 'live-record',
        revision_id: 'frozen-revision',
        source_type: 'signature_witness_request',
        source_id: 'witness-request',
      }),
      NOW,
    )

    expect(witnessWork).toMatchObject({
      kind: 'witness_requested',
      recordId: 'live-record',
      revisionId: 'frozen-revision',
      sourceType: 'signature_witness_request',
      sourceId: 'witness-request',
    })
    const groups = groupWorkItems([witnessWork], NOW)
    expect(groups.today).toEqual([witnessWork])
    expect(groups.following).toEqual([])
  })
})

function item(overrides: Partial<WorkItem> = {}): WorkItem {
  return {
    kind: 'review_requested',
    recordId: 'r1',
    identifier: 'EXP-1',
    title: 'Item',
    projectId: 'p1',
    reason: 'Review requested',
    dueAt: null,
    state: 'needs_action',
    createdAt: null,
    ...overrides,
  }
}

describe('countByKind', () => {
  it('counts each kind', () => {
    const counts = countByKind([
      item(),
      item(),
      item({ kind: 'run_failed' }),
      item({ kind: 'run_waiting' }),
      item({ kind: 'data_issue' }),
      item({ kind: 'material_expiring' }),
      item({ kind: 'cell_conflict' }),
      item({ kind: 'following' }),
      item({ kind: 'witness_requested' }),
      item({ kind: 'review_returned' }),
      item({ kind: 'calibration_overdue' }),
      item({ kind: 'qualification_requested' }),
    ])

    expect(counts).toEqual({
      review_requested: 2,
      witness_requested: 1,
      run_failed: 1,
      run_waiting: 1,
      data_issue: 1,
      material_expiring: 1,
      reorder_requested: 0,
      reorder_incoming: 0,
      cell_conflict: 1,
      approval_requested: 0,
      review_returned: 1,
      approval_unsigned: 0,
      witness_signed: 0,
      access_requested: 0,
      access_decided: 0,
      agent_proposal: 0,
      agent_action_request: 0,
      watcher_finding: 0,
      qc_violation: 0,
      plugin_note: 0,
      pipeline_item: 0,
      invitation_accepted: 0,
      verification_requested: 0,
      verification_granted: 0,
      sample_awaiting_release: 0,
      sample_hold_exceeded: 0,
      calibration_overdue: 1,
      qualification_requested: 1,
      qualification_granted: 0,
      request_submitted: 0,
      request_update: 0,
      shipment_incoming: 0,
      following: 1,
      project_following: 0,
    })
  })
})

describe('toWorkItem for the waiting states', () => {
  it.each([
    'review_returned',
    'approval_unsigned',
    'witness_signed',
    'access_requested',
    'access_decided',
    'agent_proposal',
    'agent_action_request',
    'watcher_finding',
    'qc_violation',
    'plugin_note',
    'pipeline_item',
    'invitation_accepted',
    'verification_requested',
    'verification_granted',
    'sample_awaiting_release',
    'sample_hold_exceeded',
    'calibration_overdue',
    'qualification_requested',
    'qualification_granted',
  ])(
    'keeps %s as its own kind instead of folding it into Following',
    (kind) => {
      expect(toWorkItem(wire({ kind }), NOW).kind).toBe(kind)
    },
  )
})

describe('fetchWorkItems', () => {
  it('orders the inbox by due date, so the toolbar copy is true', async () => {
    let query = ''

    const client = Object.assign(createDataClient(), {
      list: async (_resource: string, q = '') => {
        query = q

        return []
      },
    })

    await fetchWorkItems(client)
    expect(query).toContain('order=due_at.asc')
  })
})

describe('groupWorkItems', () => {
  it('groups needs-action items by due date and separates follows', () => {
    const groups = groupWorkItems(
      [
        item({ dueAt: '2026-09-25T12:00:00+01:00', recordId: 'today' }),
        item({ dueAt: '2026-09-28T09:40:00+01:00', recordId: 'week' }),
        item({ dueAt: '2026-10-20T09:40:00+01:00', recordId: 'later' }),
        item({ dueAt: null, recordId: 'no-due' }),
        item({ kind: 'following', state: 'following', recordId: 'follow' }),
      ],
      NOW,
    )

    expect(groups.today.map((i) => i.recordId)).toEqual(['today'])
    expect(groups.nextSevenDays.map((i) => i.recordId)).toEqual(['week'])
    expect(
      groups.later
        .map((i) => i.recordId)
        .sort((a, b) => String(a).localeCompare(String(b))),
    ).toEqual(['later', 'no-due'])
    expect(groups.following.map((i) => i.recordId)).toEqual(['follow'])
  })

  it('leads with a returned review even when it has no due date', () => {
    const groups = groupWorkItems(
      [item({ kind: 'review_returned', dueAt: null, recordId: 'returned' })],
      NOW,
    )

    expect(groups.today.map((i) => i.recordId)).toEqual(['returned'])
    expect(groups.later).toEqual([])
  })

  it('puts items due before today in overdue, not today', () => {
    const groups = groupWorkItems(
      [item({ dueAt: '2026-09-01T09:40:00+01:00', state: 'overdue' })],
      NOW,
    )

    expect(groups.overdue).toHaveLength(1)
    expect(groups.today).toHaveLength(0)
  })

  it('says how late an overdue row is', () => {
    expect(dueLabel('2026-09-18T09:40:00+01:00', NOW)).toBe(
      'Due 18 Sep · 7 days overdue',
    )
    expect(dueLabel('2026-09-25T12:00:00+01:00', NOW)).toBe('Due 25 Sep')
    expect(dueLabel(null, NOW)).toBe('—')
  })
})

describe('readableReason', () => {
  it('shows the server ISO dates in the workspace format', () => {
    expect(readableReason('Calibration was due 2026-09-18')).toBe(
      'Calibration was due 18 Sep 2026',
    )
    expect(readableReason('Needs a witness')).toBe('Needs a witness')
  })
})
