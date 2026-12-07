import type { MilestoneTemplate } from '#/lib/milestone-templates'
import type { StudyTask, StudyWorkstream } from '#/lib/planner'
import { t } from '#/copy'

export interface PlanSourceMilestone {
  key: string
  title: string
  offsetDays: number
  phase: string | null
  clientVisible: boolean
}

export interface PlanSource {
  id: string
  kind: 'template' | 'project'
  sourceId: string
  title: string
  milestones: PlanSourceMilestone[]
}

const DAY = 86_400_000

const dayOf = (iso: string) => Math.floor(Date.parse(iso) / DAY)

/**
 * Everything a project's plan can start from: the workspace's saved
 * milestone templates first, then the plans of the other projects.
 */
export function planSources({
  templates,
  tasks,
  workstreams,
  projects,
  projectId,
}: {
  templates: readonly MilestoneTemplate[]
  tasks: readonly StudyTask[]
  workstreams: readonly Pick<StudyWorkstream, 'id' | 'name'>[]
  projects: readonly { id: string; title: string }[]
  projectId: string
}): PlanSource[] {
  const saved: PlanSource[] = templates.map((template) => ({
    id: `template:${template.id}`,
    kind: 'template',
    sourceId: template.id,
    title: template.name,
    milestones: template.milestones
      .map((milestone, index) => ({
        key: `${template.id}:${index}`,
        title: milestone.title,
        offsetDays: milestone.offsetDays,
        phase: milestone.phase,
        clientVisible: milestone.clientVisible,
      }))
      .sort((a, b) => a.offsetDays - b.offsetDays),
  }))

  const byProject = new Map<string, StudyTask[]>()

  for (const task of tasks) {
    if (task.taskType !== 'milestone' || !task.projectId) continue

    if (task.projectId === projectId) continue
    const bucket = byProject.get(task.projectId)

    if (bucket) bucket.push(task)
    else byProject.set(task.projectId, [task])
  }

  const titles = new Map(projects.map((summary) => [summary.id, summary.title]))
  const phaseNames = new Map(workstreams.map((w) => [w.id, w.name]))

  const plans: PlanSource[] = [...byProject].map(([sourceId, items]) => {
    const sorted = items
      .slice()
      .sort((a, b) => (a.dueAt ?? '').localeCompare(b.dueAt ?? ''))

    const firstDue = sorted.find((item) => item.dueAt)?.dueAt
    const first = firstDue ? dayOf(firstDue) : null

    return {
      id: `project:${sourceId}`,
      kind: 'project',
      sourceId,
      title:
        titles.get(sourceId) ?? t('projects.projectMilestones.untitledProject'),
      milestones: sorted.map((item) => ({
        key: item.id,
        title: item.title,
        offsetDays:
          item.dueAt && first !== null ? dayOf(item.dueAt) - first : 0,
        phase: item.workstreamId
          ? (phaseNames.get(item.workstreamId) ?? null)
          : null,
        clientVisible: item.clientVisible,
      })),
    }
  })

  return [...saved, ...plans]
}
