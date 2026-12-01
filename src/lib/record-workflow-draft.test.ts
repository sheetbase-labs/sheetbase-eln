// @vitest-environment node
import { describe, expect, it } from 'vitest'

import {
  addStatus,
  canRemoveStatus,
  defaultMoveTarget,
  draftProblems,
  removeStatus,
  renameStatus,
  sameDraft,
  setCategory,
  setNeedsReview,
  setNeedsSignature,
  shiftStatus,
  startAt,
  statusesIn,
  toDraft,
  toPayload,
} from './record-workflow-draft'
import type { DraftWords } from './record-workflow-draft'
import type { RecordWorkflow } from './record-workflows'

const WORDS: DraftWords = {
  inReview: 'In review',
  approved: 'Approved',
  changesRequested: 'Changes requested',
  awaitingSignature: 'Awaiting signature',
  signed: 'Signed',
  newStatus: 'New status',
}

const status = (
  key: string,
  category: RecordWorkflow['statuses'][number]['category'],
  extra: Partial<RecordWorkflow['statuses'][number]> = {},
) => ({
  key,
  label: key.replace('_', ' '),
  category,
  position: 0,
  isInitial: false,
  setBy: null,
  ...extra,
})

const SIMPLE: RecordWorkflow = {
  id: 'w',
  kind: 'report',
  source: 'kind',
  preset: 'simple',
  needsReview: false,
  needsSignature: false,
  reasonWhenBackwards: false,
  requiredFields: [],
  movedBy: 'editors',
  version: 3,
  canManage: true,
  statuses: [
    status('draft', 'not_started', { isInitial: true }),
    status('in_progress', 'active'),
    status('completed', 'done'),
    status('cancelled', 'cancelled'),
  ],
}

const keys = (d: ReturnType<typeof toDraft>) => d.statuses.map((s) => s.key)

describe('a workflow draft', () => {
  it('round-trips a workflow to the payload a save sends', () => {
    const payload = toPayload(toDraft(SIMPLE))

    expect(payload.statuses.map((s) => s.key)).toEqual([
      'draft',
      'in_progress',
      'completed',
      'cancelled',
    ])
    expect(payload.statuses[0]).toMatchObject({ isInitial: true, setBy: null })
    expect(payload.needsReview).toBe(false)
  })

  it('adds a status without a key, in its category', () => {
    const { draft, uid } = addStatus(toDraft(SIMPLE), 'active', 'Staining')

    expect(draft.statuses.map((s) => s.label)).toEqual([
      'draft',
      'in progress',
      'Staining',
      'completed',
      'cancelled',
    ])
    expect(draft.statuses.find((s) => s.uid === uid)?.key).toBeNull()
    expect(toPayload(draft).statuses[2]).not.toHaveProperty('key')
  })

  it('renames without touching the key, so records keep their status', () => {
    const draft = renameStatus(toDraft(SIMPLE), 'in_progress', 'Running')

    expect(draft.statuses[1]).toMatchObject({
      key: 'in_progress',
      label: 'Running',
    })
  })

  it('keeps statuses in category order when one changes category', () => {
    const draft = setCategory(toDraft(SIMPLE), 'in_progress', 'cancelled')

    expect(keys(draft)).toEqual([
      'draft',
      'completed',
      'cancelled',
      'in_progress',
    ])
    expect(statusesIn(draft, 'cancelled').map((s) => s.key)).toEqual([
      'cancelled',
      'in_progress',
    ])
  })

  it('moves a status within its category only', () => {
    let draft = addStatus(toDraft(SIMPLE), 'active', 'Second').draft

    draft = shiftStatus(draft, 'in_progress', 1)
    expect(statusesIn(draft, 'active').map((s) => s.label)).toEqual([
      'Second',
      'in progress',
    ])
    expect(shiftStatus(draft, 'in_progress', 1)).toEqual(draft)
  })

  it('keeps exactly one place for new records to start', () => {
    const { draft, uid } = addStatus(toDraft(SIMPLE), 'not_started', 'Planned')
    const moved = startAt(draft, uid)

    expect(
      moved.statuses.filter((s) => s.isInitial).map((s) => s.label),
    ).toEqual(['Planned'])
    expect(
      startAt(moved, 'in_progress').statuses.filter((s) => s.isInitial),
    ).toHaveLength(1)

    // Removing the start hands it to the next Not started status.
    expect(
      removeStatus(moved, uid).statuses.find((s) => s.isInitial)?.key,
    ).toBe('draft')
  })

  it('will not remove the last Not started or Done status, or one a rule needs', () => {
    const draft = toDraft(SIMPLE)

    expect(canRemoveStatus(draft, 'draft')).toBe(false)
    expect(canRemoveStatus(draft, 'completed')).toBe(false)
    expect(canRemoveStatus(draft, 'in_progress')).toBe(true)

    const reviewed = setNeedsReview(draft, true, WORDS)
    const review = reviewed.statuses.find((s) => s.setBy === 'review')

    expect(review && canRemoveStatus(reviewed, review.uid)).toBe(false)
  })

  it('says what stops a draft being saved', () => {
    const draft = toDraft(SIMPLE)

    expect(draftProblems(draft)).toEqual([])
    expect(draftProblems(renameStatus(draft, 'completed', '  '))).toEqual([
      'emptyName',
    ])
    expect(
      draftProblems(renameStatus(draft, 'completed', 'In Progress')),
    ).toEqual(['duplicateName'])
    expect(draftProblems(removeStatus(draft, 'completed'))).toEqual(['noDone'])
  })

  it('compares drafts by what they would save, not by row ids', () => {
    expect(sameDraft(toDraft(SIMPLE), toDraft(SIMPLE))).toBe(true)
    expect(
      sameDraft(
        toDraft(SIMPLE),
        renameStatus(toDraft(SIMPLE), 'draft', 'To do'),
      ),
    ).toBe(false)
  })

  it('suggests where a removed status’s records go', () => {
    const draft = toDraft(SIMPLE)

    expect(defaultMoveTarget(draft, 'cancelled')?.key).toBe('draft')
    expect(defaultMoveTarget(draft, 'in_progress')?.key).toBe('draft')
  })
})

describe('rules that need statuses', () => {
  it('turning review on gives a record somewhere to be sent, returned and approved', () => {
    const draft = setNeedsReview(toDraft(SIMPLE), true, WORDS)

    expect(draft.needsReview).toBe(true)
    expect(draft.statuses.find((s) => s.setBy === 'review')).toMatchObject({
      label: 'In review',
      category: 'in_review',
    })
    expect(draft.statuses.find((s) => s.setBy === 'return')?.category).toBe(
      'active',
    )
    // The one Done status becomes the approval, so only an approval reaches Done.
    expect(draft.statuses.find((s) => s.setBy === 'approval')?.category).toBe(
      'done',
    )
    expect(draftProblems(draft)).toEqual([])
  })

  it('turning a signature on adds Awaiting signature and Signed', () => {
    const reviewed = setNeedsReview(toDraft(SIMPLE), true, WORDS)
    const draft = setNeedsSignature(reviewed, true, WORDS)

    expect(draft.needsSignature).toBe(true)
    expect(draft.statuses.find((s) => s.setBy === 'signature')).toMatchObject({
      label: 'Signed',
      category: 'done',
    })
    expect(draft.statuses.find((s) => s.setBy === 'approval')?.category).toBe(
      'in_review',
    )
  })

  it('turning a signature on also turns review on', () => {
    const draft = setNeedsSignature(toDraft(SIMPLE), true, WORDS)

    expect(draft.needsReview).toBe(true)
    expect(draft.needsSignature).toBe(true)
    expect(
      toPayload(draft)
        .statuses.filter((s) => s.setBy)
        .map((s) => s.setBy)
        .sort((a, b) => String(a).localeCompare(String(b))),
    ).toEqual(['approval', 'return', 'review', 'signature'])
  })

  it('turning review off turns the signature off and keeps the statuses', () => {
    const regulated = setNeedsSignature(toDraft(SIMPLE), true, WORDS)
    const draft = setNeedsReview(regulated, false, WORDS)

    expect(draft.needsReview).toBe(false)
    expect(draft.needsSignature).toBe(false)
    expect(draft.statuses.length).toBe(regulated.statuses.length)
  })

  it('turning the signature off puts the approval back in Done', () => {
    const regulated = setNeedsSignature(toDraft(SIMPLE), true, WORDS)
    const draft = setNeedsSignature(regulated, false, WORDS)

    expect(draft.statuses.find((s) => s.setBy === 'approval')?.category).toBe(
      'done',
    )
  })
})
