import { t } from '#/copy'
import { ladderTone } from '#/lib/status-tone'
import type { Tone } from '#/components/ui/status'

/** A project in a state the ladder doesn't know is still being worked on. */
export function statusTone(status: string): Tone {
  return ladderTone(status) ?? 'progress'
}

export function statusLabel(status: string) {
  switch (status) {
    case 'in_review':
      return t('projects.projectsRoute.status.inReview')
    case 'complete':
      return t('projects.projectsRoute.status.complete')
    case 'on_hold':
      return t('projects.projectsRoute.status.onHold')
    case 'archived':
      return t('projects.projectsRoute.status.archived')
    default:
      return t('projects.projectsRoute.status.inProgress')
  }
}
