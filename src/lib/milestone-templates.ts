import type { DataClient } from './data-client'

export interface MilestoneTemplatePhase {
  name: string
  color?: string
}

export interface MilestoneTemplateMilestone {
  title: string
  offsetDays: number
  phase: string | null
  clientVisible: boolean
  description?: string
  conditions: string[]
}

export interface MilestoneTemplate {
  id: string
  workspaceId: string
  name: string
  description: string | null
  phases: MilestoneTemplatePhase[]
  milestones: MilestoneTemplateMilestone[]
  version: number
  updatedAt: string
}

interface MilestoneTemplateWire {
  id: string
  workspace_id: string
  name: string
  description: string | null
  phases: MilestoneTemplatePhase[] | null
  milestones: MilestoneTemplateMilestone[] | null
  version: number
  updated_at: string
}

export interface ApplyMilestoneTemplateResult {
  phases: number
  phasesReused: number
  milestones: number
  conditions: number
}

export const milestoneTemplateQueryKeys = {
  all: (workspaceId: string) => ['milestone-templates', workspaceId] as const,
}

function toMilestoneTemplate(wire: MilestoneTemplateWire): MilestoneTemplate {
  return {
    id: wire.id,
    workspaceId: wire.workspace_id,
    name: wire.name,
    description: wire.description,
    phases: wire.phases ?? [],
    milestones: (wire.milestones ?? []).map((milestone) => ({
      ...milestone,
      phase: milestone.phase ?? null,
      clientVisible: milestone.clientVisible === true,
      conditions: milestone.conditions,
    })),
    version: wire.version,
    updatedAt: wire.updated_at,
  }
}

export async function fetchMilestoneTemplates(
  client: DataClient,
  workspaceId: string,
): Promise<MilestoneTemplate[]> {
  const rows = await client.list<MilestoneTemplateWire>(
    'milestone_templates',
    `?workspace_id=eq.${encodeURIComponent(workspaceId)}&select=id,workspace_id,name,description,phases,milestones,version,updated_at&order=name.asc`,
  )

  return rows.map(toMilestoneTemplate)
}

export interface MilestoneTemplateDraft {
  name: string
  description: string
  phases: MilestoneTemplatePhase[]
  milestones: MilestoneTemplateMilestone[]
}

const wireMilestones = (milestones: MilestoneTemplateMilestone[]) =>
  milestones.map((milestone) => ({
    title: milestone.title.trim(),
    offsetDays: milestone.offsetDays,
    phase: milestone.phase || null,
    clientVisible: milestone.clientVisible,
    description: milestone.description?.trim() || null,
    conditions: milestone.conditions
      .map((condition) => condition.trim())
      .filter(Boolean),
  }))

const wirePhases = (phases: MilestoneTemplatePhase[]) =>
  phases.map((phase) => ({
    name: phase.name.trim(),
    color: phase.color || null,
  }))

export async function createMilestoneTemplate(
  client: DataClient,
  workspaceId: string,
  draft: MilestoneTemplateDraft,
): Promise<MilestoneTemplate> {
  const wire = await client.rpc<MilestoneTemplateWire>(
    'create_milestone_template',
    {
      p_workspace_id: workspaceId,
      p_name: draft.name.trim(),
      p_description: draft.description.trim() || null,
      p_phases: wirePhases(draft.phases),
      p_milestones: wireMilestones(draft.milestones),
    },
  )

  return toMilestoneTemplate(wire)
}

export async function updateMilestoneTemplate(
  client: DataClient,
  input: { id: string; version: number; draft: MilestoneTemplateDraft },
): Promise<MilestoneTemplate> {
  const wire = await client.rpc<MilestoneTemplateWire>(
    'update_milestone_template',
    {
      p_template_id: input.id,
      p_expected_version: input.version,
      p_name: input.draft.name.trim(),
      p_description: input.draft.description.trim(),
      p_phases: wirePhases(input.draft.phases),
      p_milestones: wireMilestones(input.draft.milestones),
    },
  )

  return toMilestoneTemplate(wire)
}

export async function deleteMilestoneTemplate(
  client: DataClient,
  id: string,
): Promise<void> {
  await client.rpc('delete_milestone_template', { p_template_id: id })
}

export async function saveProjectPlanAsMilestoneTemplate(
  client: DataClient,
  input: { projectId: string; name: string; description?: string },
): Promise<MilestoneTemplate> {
  const wire = await client.rpc<MilestoneTemplateWire>(
    'save_project_plan_as_milestone_template',
    {
      p_project_id: input.projectId,
      p_name: input.name.trim(),
      p_description: input.description?.trim() || null,
    },
  )

  return toMilestoneTemplate(wire)
}

export async function applyMilestoneTemplate(
  client: DataClient,
  input: { projectId: string; templateId: string; startDate: string },
): Promise<ApplyMilestoneTemplateResult> {
  return client.rpc<ApplyMilestoneTemplateResult>('apply_milestone_template', {
    p_project_id: input.projectId,
    p_template_id: input.templateId,
    p_start_date: input.startDate,
  })
}

/** The day a milestone falls on when its plan starts on `startDate`. */
export function templateDueDate(startDate: string, offsetDays: number): string {
  const due = new Date(`${startDate}T00:00:00Z`)
  due.setUTCDate(due.getUTCDate() + offsetDays)

  return due.toISOString().slice(0, 10)
}

/** How long the plan runs, in days from its start to its last milestone. */
export function templateSpanDays(template: {
  milestones: readonly { offsetDays: number }[]
}): number {
  return template.milestones.reduce(
    (max, milestone) => Math.max(max, milestone.offsetDays),
    0,
  )
}
