/**
 * The editable copy of a workflow on Settings → Workflows: the statuses in
 * their five categories and the rules, changed one small step at a time and
 * sent to `save_record_workflow` as a whole.
 *
 * Every function is pure: it takes a draft and returns the next one.
 */
import { STATUS_CATEGORIES } from '#/lib/record-workflows'
import type {
  RecordWorkflow,
  StatusCategory,
  WorkflowPayload,
} from '#/lib/record-workflows'

type SetBy = 'review' | 'return' | 'approval' | 'signature'

export interface DraftStatus {
  /** What records store. Absent until the server has made one. */
  key: string | null
  /** Identifies the row on screen before it has a key. */
  uid: string
  label: string
  category: StatusCategory
  isInitial: boolean
  setBy: SetBy | null
}

export interface WorkflowDraft {
  statuses: DraftStatus[]
  needsReview: boolean
  needsSignature: boolean
  reasonWhenBackwards: boolean
  requiredFields: string[]
  movedBy: 'editors' | 'owner_assignee'
}

/** The words a status the rules add is given. */
export interface DraftWords {
  inReview: string
  approved: string
  changesRequested: string
  awaitingSignature: string
  signed: string
  newStatus: string
}

let counter = 0

const uidFor = (): string => {
  counter += 1

  return `new-${counter}`
}

const CATEGORY_ORDER = new Map<StatusCategory, number>(
  STATUS_CATEGORIES.map((category, index) => [category, index]),
)

/** Statuses sit in category order; within a category the order is theirs. */
function arranged(statuses: DraftStatus[]): DraftStatus[] {
  const sorted = statuses
    .map((status, index) => ({ status, index }))
    .sort(
      (a, b) =>
        (CATEGORY_ORDER.get(a.status.category) ?? 0) -
          (CATEGORY_ORDER.get(b.status.category) ?? 0) || a.index - b.index,
    )
    .map((entry) => entry.status)

  // Exactly one status starts a record, and it is a Not started one.
  const starts = sorted.filter(
    (s) => s.isInitial && s.category === 'not_started',
  )

  const first = starts[0] ?? sorted.find((s) => s.category === 'not_started')

  return sorted.map((s) => ({ ...s, isInitial: s === first }))
}

export function toDraft(workflow: RecordWorkflow): WorkflowDraft {
  return {
    statuses: arranged(
      workflow.statuses.map((s) => ({
        key: s.key,
        uid: s.key,
        label: s.label,
        category: s.category,
        isInitial: s.isInitial,
        setBy: s.setBy,
      })),
    ),
    needsReview: workflow.needsReview,
    needsSignature: workflow.needsSignature,
    reasonWhenBackwards: workflow.reasonWhenBackwards,
    requiredFields: [...workflow.requiredFields],
    movedBy: workflow.movedBy,
  }
}

/** What `save_record_workflow` takes. */
export function toPayload(draft: WorkflowDraft): WorkflowPayload {
  return {
    statuses: arranged(draft.statuses).map((s) => {
      const status: WorkflowPayload['statuses'][number] = {
        label: s.label.trim(),
        category: s.category,
        isInitial: s.isInitial,
        setBy: s.setBy,
      }

      if (s.key) status.key = s.key

      return status
    }),
    needsReview: draft.needsReview,
    needsSignature: draft.needsSignature,
    reasonWhenBackwards: draft.reasonWhenBackwards,
    requiredFields: draft.requiredFields,
    movedBy: draft.movedBy,
  }
}

/** Whether two drafts would save the same workflow. */
export function sameDraft(a: WorkflowDraft, b: WorkflowDraft): boolean {
  return JSON.stringify(toPayload(a)) === JSON.stringify(toPayload(b))
}

/** What stops a draft being saved yet, in the words of the page's copy keys. */
export type DraftProblem = 'emptyName' | 'duplicateName' | 'noStart' | 'noDone'

export function draftProblems(draft: WorkflowDraft): DraftProblem[] {
  const problems = new Set<DraftProblem>()
  const seen = new Set<string>()

  for (const status of draft.statuses) {
    const name = status.label.trim().toLowerCase()

    if (!name) problems.add('emptyName')
    else if (seen.has(name)) problems.add('duplicateName')
    else seen.add(name)
  }

  if (!draft.statuses.some((s) => s.category === 'not_started')) {
    problems.add('noStart')
  }

  if (!draft.statuses.some((s) => s.category === 'done')) {
    problems.add('noDone')
  }

  return [...problems]
}

export function statusesIn(
  draft: WorkflowDraft,
  category: StatusCategory,
): DraftStatus[] {
  return draft.statuses.filter((s) => s.category === category)
}

export function addStatus(
  draft: WorkflowDraft,
  category: StatusCategory,
  label: string,
) {
  const uid = uidFor()

  return {
    uid,
    draft: {
      ...draft,
      statuses: arranged([
        ...draft.statuses,
        {
          key: null,
          uid,
          label,
          category,
          isInitial: false,
          setBy: null,
        },
      ]),
    },
  }
}

function mapStatus(
  draft: WorkflowDraft,
  uid: string,
  change: (status: DraftStatus) => DraftStatus,
): WorkflowDraft {
  return {
    ...draft,
    statuses: arranged(
      draft.statuses.map((s) => (s.uid === uid ? change(s) : s)),
    ),
  }
}

export const renameStatus = (
  draft: WorkflowDraft,
  uid: string,
  label: string,
): WorkflowDraft => mapStatus(draft, uid, (s) => ({ ...s, label }))

/** Where new records start; only a Not started status can be it. */
export const startAt = (draft: WorkflowDraft, uid: string): WorkflowDraft => ({
  ...draft,
  statuses: arranged(
    draft.statuses.map((s) => ({
      ...s,
      isInitial: s.uid === uid && s.category === 'not_started',
    })),
  ),
})

/** Moves a status to another category, last in it. */
export function setCategory(
  draft: WorkflowDraft,
  uid: string,
  category: StatusCategory,
): WorkflowDraft {
  const moved = draft.statuses.find((s) => s.uid === uid)

  if (!moved || moved.category === category) return draft

  return {
    ...draft,
    statuses: arranged([
      ...draft.statuses.filter((s) => s.uid !== uid),
      { ...moved, category, isInitial: false },
    ]),
  }
}

/** One place up or down among the statuses of its category. */
export function shiftStatus(
  draft: WorkflowDraft,
  uid: string,
  by: -1 | 1,
): WorkflowDraft {
  const status = draft.statuses.find((s) => s.uid === uid)

  if (!status) return draft

  const peers = statusesIn(draft, status.category)
  const at = peers.findIndex((s) => s.uid === uid)
  const other = peers.at(at + by)

  if (!other || at + by < 0) return draft

  return {
    ...draft,
    statuses: arranged(
      draft.statuses.map((s) => {
        if (s.uid === uid) return other

        if (s.uid === other.uid) return status

        return s
      }),
    ),
  }
}

export function removeStatus(draft: WorkflowDraft, uid: string): WorkflowDraft {
  return {
    ...draft,
    statuses: arranged(draft.statuses.filter((s) => s.uid !== uid)),
  }
}

/** Whether a status can go: a workflow keeps one Not started and one Done. */
export function canRemoveStatus(draft: WorkflowDraft, uid: string): boolean {
  const status = draft.statuses.find((s) => s.uid === uid)

  if (!status) return false

  if (status.setBy && rulesNeed(draft, status.setBy)) return false

  if (status.category === 'not_started' || status.category === 'done') {
    return statusesIn(draft, status.category).length > 1
  }

  return draft.statuses.length > 2
}

function rulesNeed(draft: WorkflowDraft, setBy: SetBy): boolean {
  if (setBy === 'review' || setBy === 'approval') return draft.needsReview

  if (setBy === 'signature') return draft.needsSignature

  return false
}

const holds = (draft: WorkflowDraft, setBy: SetBy) =>
  draft.statuses.find((s) => s.setBy === setBy)

function mark(
  draft: WorkflowDraft,
  setBy: SetBy,
  fit: { category: StatusCategory; label: string },
): WorkflowDraft {
  if (holds(draft, setBy)) return draft

  const free = draft.statuses.find(
    (s) => s.category === fit.category && !s.setBy,
  )

  if (free) {
    return mapStatus(draft, free.uid, (s) => ({ ...s, setBy }))
  }

  return {
    ...draft,
    statuses: arranged([
      ...draft.statuses,
      {
        key: null,
        uid: uidFor(),
        label: fit.label,
        category: fit.category,
        isInitial: false,
        setBy,
      },
    ]),
  }
}

/**
 * Turning the review rule on gives the workflow somewhere for a record to be
 * sent for review, to be returned and to be approved; turning it off keeps
 * those statuses (they can still be used by hand) and stops requiring them.
 */
export function setNeedsReview(
  draft: WorkflowDraft,
  on: boolean,
  words: DraftWords,
): WorkflowDraft {
  if (!on) {
    return { ...draft, needsReview: false, needsSignature: false }
  }

  let next: WorkflowDraft = { ...draft, needsReview: true }

  next = mark(next, 'review', { category: 'in_review', label: words.inReview })
  next = mark(next, 'return', {
    category: 'active',
    label: words.changesRequested,
  })

  return mark(next, 'approval', { category: 'done', label: words.approved })
}

/**
 * A signature locks the record, so it follows the approval: the approval
 * status moves to In review as "Awaiting signature" and a Done status "Signed"
 * is the signature. Turning it off puts the approval back in Done.
 */
export function setNeedsSignature(
  draft: WorkflowDraft,
  on: boolean,
  words: DraftWords,
): WorkflowDraft {
  if (!on) {
    return {
      ...draft,
      needsSignature: false,
      statuses: arranged(
        draft.statuses.map((s) =>
          s.setBy === 'approval' && s.category === 'in_review'
            ? { ...s, category: 'done' }
            : s,
        ),
      ),
    }
  }

  const base = draft.needsReview ? draft : setNeedsReview(draft, true, words)
  let next: WorkflowDraft = { ...base, needsSignature: true }
  const approval = holds(next, 'approval')

  if (approval?.category === 'done' && !holds(next, 'signature')) {
    // The approval was the end of the line; the signature is now.
    next = mapStatus(next, approval.uid, (s) => ({
      ...s,
      category: 'in_review',
      label:
        s.label.trim() === words.approved ? words.awaitingSignature : s.label,
    }))
  }

  return mark(next, 'signature', { category: 'done', label: words.signed })
}

export function setRequiredField(
  draft: WorkflowDraft,
  field: string,
  on: boolean,
): WorkflowDraft {
  const rest = draft.requiredFields.filter((f) => f !== field)

  return { ...draft, requiredFields: on ? [...rest, field] : rest }
}

/** Where a status's records go when it is removed, by default: the first other status of its category. */
export function defaultMoveTarget(
  draft: WorkflowDraft,
  uid: string,
): DraftStatus | null {
  const status = draft.statuses.find((s) => s.uid === uid)

  if (!status) return null

  return (
    draft.statuses.find(
      (s) => s.uid !== uid && s.category === status.category,
    ) ??
    draft.statuses.find((s) => s.uid !== uid && s.isInitial) ??
    null
  )
}
