/**
 * The experiment header's one primary button, chosen by where the experiment
 * is in its life and by who is looking. Submit and Sign are handed up by the
 * notebook while it is open; everywhere else they are links into it.
 */
import { customStatusCategory, statusIsIn } from '#/lib/workflow-words'
import type { StatusCategory } from '#/lib/record-workflows'

export type NextStepKind =
  'start' | 'submit' | 'finish' | 'resume' | 'approve' | 'sign'

export type NextStepRole = 'reader' | 'author' | 'reviewer'

export interface NextStepInput {
  status: string
  locked: boolean
  archived: boolean
  /** Whether the person may change this record at all. */
  canWrite: boolean
  /** Regulated labs submit for review; others may simply finish. */
  regulated: boolean
  /** The experiment's reviewer is the person looking, and not its author. */
  isReviewer: boolean
  /**
   * The lab's own workflow, when it wrote one: whether it finishes work through
   * review, and the status Finish moves to (the first done status no review
   * alone sets), or null when there is none.
   */
  custom?: { needsReview: boolean; finishStatus: string | null } | null
}

export interface NextStep {
  role: NextStepRole
  /** The one primary button, or none when the next move is someone else's. */
  primary: NextStepKind | null
  /** Buttons that stay beside it but are not the main one. */
  secondary: readonly ('submit' | 'finish' | 'reopen' | 'resume')[]
  /** Approve and Request changes sit in the header for the reviewer. */
  reviewing: boolean
  /** Whether the ⋯ menu offers things only the author does (new run, move,
   * archive, template, booking). A reviewer reads the submitted version. */
  authoring: boolean
}

export function experimentNextStep(input: NextStepInput): NextStep {
  const { status } = input

  if (input.archived || !input.canWrite) {
    // A reader has no next step. A locked, approved record still offers Sign
    // from the notebook, to whoever holds a signature to give.
    return {
      role: 'reader',
      primary: null,
      secondary: [],
      reviewing: false,
      authoring: false,
    }
  }

  if (
    statusIsIn('experiment', status, 'in_review', ['in_review']) &&
    input.isReviewer
  ) {
    return {
      role: 'reviewer',
      primary: 'approve',
      secondary: [],
      reviewing: true,
      authoring: false,
    }
  }

  const author = (
    primary: NextStepKind | null,
    secondary: NextStep['secondary'] = [],
  ): NextStep => ({
    role: 'author',
    primary,
    secondary,
    reviewing: false,
    authoring: true,
  })

  // A lab's own statuses lead by their category, like the built-in ones do by
  // their words; the lab moves between its statuses from the status menu.
  const own = customStatusCategory(status, 'experiment')

  if (own !== null) return customNextStep(own, input, author)

  switch (status) {
    case 'draft':
    case 'planned':
      return author('start')
    case 'in_progress':
      return input.regulated ? author('submit') : author('finish', ['submit'])
    case 'returned':
      return author('submit')
    case 'on_hold':
      return author('resume')
    case 'completed':
      return author(null, ['reopen'])
    case 'approved':
      return author(input.locked ? 'sign' : null)
    default:
      return author(null)
  }
}

/** The next step in a lab's own workflow, by the category its status is in. */
function customNextStep(
  category: StatusCategory,
  input: NextStepInput,
  author: (
    primary: NextStepKind | null,
    secondary?: NextStep['secondary'],
  ) => NextStep,
): NextStep {
  switch (category) {
    case 'not_started':
      return author('start')
    case 'active':
      // Work that needs review, or has no status to finish into, goes to review.
      return input.custom?.needsReview || !input.custom?.finishStatus
        ? author('submit')
        : author('finish', ['submit'])
    case 'done':
      return author(input.locked ? 'sign' : null)
    default:
      return author(null)
  }
}
