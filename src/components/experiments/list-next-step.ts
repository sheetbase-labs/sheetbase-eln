import { customStatusCategory, isReturnedStatus } from '#/lib/workflow-words'
import { t } from '#/copy'

export interface ListNextStep {
  label: string

  yours: boolean
}

export function listNextStep(
  row: {
    statusKey: string
    ownerId: string
    assigneeId?: string | null
    reviewerId: string | null
    archived?: boolean
  },
  userId: string,
): ListNextStep | null {
  if (row.archived) return null

  const author = row.ownerId === userId || row.assigneeId === userId
  const reviewer = row.reviewerId === userId

  const own = customStatusCategory(row.statusKey, 'experiment')

  if (own !== null) {
    if (isReturnedStatus('experiment', row.statusKey))
      return {
        label: t('projects.experimentsList.next.changes'),
        yours: author,
      }

    switch (own) {
      case 'not_started':
        return {
          label: t('projects.experimentsList.next.start'),
          yours: author,
        }
      case 'active':
        return {
          label: t('projects.experimentsList.next.finish'),
          yours: author,
        }
      case 'in_review':
        return reviewer
          ? { label: t('projects.experimentsList.next.review'), yours: true }
          : {
              label: t('projects.experimentsList.next.waiting'),
              yours: false,
            }
      default:
        return null
    }
  }

  switch (row.statusKey) {
    case 'draft':
    case 'planned':
      return { label: t('projects.experimentsList.next.start'), yours: author }
    case 'in_progress':
      return {
        label: t('projects.experimentsList.next.finish'),
        yours: author,
      }
    case 'returned':
      return {
        label: t('projects.experimentsList.next.changes'),
        yours: author,
      }
    case 'in_review':
      return reviewer
        ? { label: t('projects.experimentsList.next.review'), yours: true }
        : { label: t('projects.experimentsList.next.waiting'), yours: false }
    case 'paused':
    case 'on_hold':
      return { label: t('projects.experimentsList.next.resume'), yours: author }
    default:
      return null
  }
}
