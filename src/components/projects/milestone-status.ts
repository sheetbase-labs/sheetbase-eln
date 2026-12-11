import type { Tone } from '#/components/ui/status'
import { now as appNow } from '#/lib/clock'
import { formatDay as formatPlanDay } from '#/lib/format-date'
import type { StudyTask } from '#/lib/planner'
import { t } from '#/copy'

export interface MilestoneStatus {
  tone: Tone
  label: string
}

export function milestoneStatus(task: StudyTask): MilestoneStatus {
  if (task.status === 'completed')
    return { tone: 'ok', label: t('projects.projectMilestones.status.done') }

  const due = task.dueAt ? Date.parse(task.dueAt) : null

  if (due && due < appNow().getTime())
    return { tone: 'bad', label: t('projects.projectMilestones.status.late') }

  if (task.status === 'blocked')
    return {
      tone: 'bad',
      label: t('projects.projectMilestones.status.blocked'),
    }

  if (task.status === 'review')
    return {
      tone: 'review',
      label: t('projects.projectMilestones.status.inReview'),
    }

  if (task.status === 'in_progress')
    return {
      tone: 'progress',
      label: t('projects.projectMilestones.status.inProgress'),
    }

  return {
    tone: 'none',
    label: t('projects.projectMilestones.status.notStarted'),
  }
}

export function daysUntil(dueAt: string, now = appNow().getTime()): number {
  const due = new Date(dueAt)
  due.setHours(0, 0, 0, 0)
  const today = new Date(now)
  today.setHours(0, 0, 0, 0)

  return Math.round((due.getTime() - today.getTime()) / 86_400_000)
}

export function formatDay(iso: string, timezone = 'UTC'): string {
  try {
    return formatPlanDay(iso, { timeZone: timezone })
  } catch {
    return formatPlanDay(iso, { timeZone: 'UTC' })
  }
}

export function relativeDay(dueAt: string, now = appNow().getTime()): string {
  const days = daysUntil(dueAt, now)

  if (days === 0) return t('projects.projectMilestones.relative.today')

  if (days > 0)
    return t('projects.projectMilestones.relative.in', { count: days })

  return t('projects.projectMilestones.relative.late', { count: -days })
}
