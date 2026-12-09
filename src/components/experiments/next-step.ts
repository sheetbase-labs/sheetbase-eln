import { customStatusCategory, statusIsIn } from '#/lib/workflow-words'
import type { StatusCategory } from '#/lib/record-workflows'

export type NextStepKind =
  'start' | 'submit' | 'finish' | 'resume' | 'approve' | 'sign'

export type NextStepRole = 'reader' | 'author' | 'reviewer'

export interface NextStepInput {
  status: string
  locked: boolean
  archived: boolean

  canWrite: boolean

  regulated: boolean

  isReviewer: boolean

  custom?: { needsReview: boolean; finishStatus: string | null } | null
}

export interface NextStep {
  role: NextStepRole

  primary: NextStepKind | null

  secondary: readonly ('submit' | 'finish' | 'reopen' | 'resume')[]

  reviewing: boolean

  authoring: boolean
}

export function experimentNextStep(input: NextStepInput): NextStep {
  const { status } = input

  if (input.archived || !input.canWrite) {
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

  const own = customStatusCategory(status, 'experiment')

  if (own !== null) return customNextStep(own, input, author)

  switch (status) {
    case 'draft':
    case 'planned':
      return author('start', ['submit'])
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
      return author('start', ['submit'])
    case 'active':
      return input.custom?.needsReview || !input.custom?.finishStatus
        ? author('submit')
        : author('finish', ['submit'])
    case 'done':
      return author(input.locked ? 'sign' : null)
    default:
      return author(null)
  }
}
