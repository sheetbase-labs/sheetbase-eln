import type { Tone } from '#/components/ui/status'
import type { StatusCategory, WorkflowStatus } from '#/lib/record-workflows'

/**
 * The one lookup from a status to its dot. Lists, boards, pages, menus and
 * Help all read it, so a word never changes its dot between screens. Add a new
 * status here rather than mapping it to a tone where it is drawn; what each
 * tone means is in `status-ladder.ts`.
 */
const TONES = {
  draft: 'draft',
  not_started: 'draft',
  planned: 'draft',
  scheduled: 'draft',
  pending: 'draft',
  queued: 'draft',
  created: 'draft',

  active: 'progress',
  open: 'progress',
  in_progress: 'progress',
  under_investigation: 'progress',
  accepted: 'progress',
  ordered: 'progress',
  in_transit: 'progress',
  reserved: 'progress',
  starting: 'progress',
  running: 'progress',
  executing: 'progress',
  sending: 'progress',
  publishing: 'progress',

  requested: 'review',
  submitted: 'review',
  in_review: 'review',
  under_review: 'review',
  review: 'review',
  awaiting: 'review',
  awaiting_approval: 'review',
  waiting: 'review',
  waiting_approval: 'review',
  staged: 'review',

  returned: 'warn',
  changes_requested: 'warn',
  on_hold: 'warn',
  paused: 'warn',
  quarantine: 'warn',
  quarantined: 'warn',
  low_stock: 'warn',
  retrying: 'warn',
  changed: 'warn',
  unassigned: 'warn',
  deprecated: 'warn',

  approved: 'ok',
  signed: 'ok',
  signed_locked: 'ok',
  locked: 'ok',
  complete: 'ok',
  completed: 'ok',
  done: 'ok',
  succeeded: 'ok',
  delivered: 'ok',
  received: 'ok',
  published: 'ok',
  effective: 'ok',
  /** A person, protocol or registry entry that is live, not work under way. */
  in_force: 'ok',
  released: 'ok',
  available: 'ok',
  ready: 'ok',
  passed: 'ok',
  stamped: 'ok',
  valid: 'ok',
  validated: 'ok',

  failed: 'bad',
  dead_letter: 'bad',
  budget_exhausted: 'bad',
  blocked: 'bad',
  overdue: 'bad',
  expired: 'bad',
  hold_exceeded: 'bad',
  invalid: 'bad',
  rejected: 'bad',
  retracted: 'bad',

  closed: 'stored',
  ended: 'stored',
  archived: 'stored',
  retired: 'stored',
  superseded: 'stored',
  withdrawn: 'stored',
  declined: 'stored',
  refused: 'stored',
  discarded: 'stored',
  skipped: 'stored',
  consumed: 'stored',
  disposed: 'stored',
  cancelled: 'stored',
  canceled: 'stored',
  void: 'stored',

  stored: 'none',
  frozen: 'none',
  unavailable: 'none',
} satisfies Record<string, Tone>

type Dashed<Word extends string> = Word extends `${infer Head}_${infer Rest}`
  ? `${Head}-${Dashed<Rest>}`
  : Word

/** Every status the lookup knows, with underscores or hyphens. */
export type KnownStatus = keyof typeof TONES | Dashed<keyof typeof TONES>

export function statusKey(status: string): string {
  return status
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
}

/**
 * The dot for a status word, or `null` when the word isn't on the ladder. It
 * knows nothing of a lab's own workflow: use `statusTone` for a record.
 */
export function ladderTone(status: string): Tone | null {
  const key = statusKey(status)

  return Object.hasOwn(TONES, key)
    ? // SAFETY: the own-key check establishes membership in the literal map.
      TONES[key as keyof typeof TONES]
    : null
}

/** The dot for a status the app defines. A state with no dot fails to compile. */
export function toneOf(status: KnownStatus): Tone {
  return ladderTone(status) ?? 'none'
}

/** A signature on an earlier version is out of date: it needs signing again. */
export function signatureRequestTone(
  state:
    | 'unassigned'
    | 'awaiting'
    | 'requested'
    | 'signed'
    | 'changed'
    | 'superseded',
): Tone {
  return toneOf(state === 'superseded' ? 'changed' : state)
}

export const CATEGORY_TONES: Record<StatusCategory, Tone> = {
  not_started: 'draft',
  active: 'progress',
  in_review: 'review',
  done: 'ok',
  cancelled: 'stored',
}

/**
 * The dot for a step of a lab's workflow. The step's category decides, except
 * that a step where work has stopped (on hold, returned) needs attention even
 * though the workflow files it under Active.
 */
export function workflowStatusTone(
  status: Pick<WorkflowStatus, 'key' | 'category' | 'setBy'>,
): Tone {
  if (status.setBy === 'return') return 'warn'

  const word = ladderTone(status.key)

  const unfinished =
    status.category !== 'done' && status.category !== 'cancelled'

  return unfinished && (word === 'warn' || word === 'bad')
    ? word
    : CATEGORY_TONES[status.category]
}
