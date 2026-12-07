import {
  proposePhaseDeleteSchema,
  proposePhaseReorderSchema,
  proposePhaseUpdateSchema,
  proposeTemplateApplySchema,
  proposeTemplateCreateSchema,
  proposeTemplateDeleteSchema,
  proposeTemplateSavePlanSchema,
  proposeTemplateUpdateSchema,
} from './cards'
import type {
  ProjectPlansAction,
  ProjectPlansProposeToolName,
  TemplateMilestoneInput,
} from './cards'
import {
  MILESTONE_TEMPLATE_APPLY_TOOL,
  MILESTONE_TEMPLATE_CREATE_TOOL,
  MILESTONE_TEMPLATE_DELETE_TOOL,
  MILESTONE_TEMPLATE_READ_TOOL,
  MILESTONE_TEMPLATE_SAVE_PLAN_TOOL,
  MILESTONE_TEMPLATE_UPDATE_TOOL,
  PHASE_DELETE_TOOL,
  PHASE_REORDER_TOOL,
  PHASE_UPDATE_TOOL,
  PROJECT_PLANS_PROPOSE_TOOL_NAMES,
} from './operations'
import { findProject, projectLabel } from '../projects/cards.server'
import { likeValue, toolDef } from '#/lib/assistant-lab-tools.server'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'
import { parse, pick } from '#/lib/assistant-upkeep.server'
import type { Lookup } from '#/lib/assistant-upkeep.server'
import type {
  AssistantProposal,
  ProposalChange,
} from '#/lib/assistant-proposals'
import type { DataClient } from '#/lib/data-client'
import type { ProviderToolDef } from '#/lib/ai-providers/types'
import type { ToolArguments } from '../define.server'

export type ProjectPlansOutcome =
  { ok: true; proposal: AssistantProposal } | { ok: false; message: string }

const NOTE =
  'The person sees a card and presses a button to do it; nothing changes until they do.'

const TEMPLATE_FIELDS_HINT =
  'Each milestone has a title and offsetDays (days after the start date), and may name one of the phases, say whether the client sees it, and list its conditions.'

export function isProjectPlansProposalTool(
  name: string,
): name is ProjectPlansProposeToolName {
  return PROJECT_PLANS_PROPOSE_TOOL_NAMES.includes(name)
}

export function projectPlansProposalDefs(): ProviderToolDef[] {
  return [
    toolDef(
      PHASE_UPDATE_TOOL,
      `Propose renaming or recolouring a phase of a project's plan (the groups of milestones on the project timeline). To add a phase use sheetbase.study.workstream_add with the project. ${NOTE}`,
      proposePhaseUpdateSchema,
    ),
    toolDef(
      PHASE_REORDER_TOOL,
      `Propose putting a project's phases in a new order on its timeline. ${NOTE}`,
      proposePhaseReorderSchema,
    ),
    toolDef(
      PHASE_DELETE_TOOL,
      `Propose deleting a phase of a project's plan. Its milestones stay, without a phase. Ask first if the person has not clearly said so. ${NOTE}`,
      proposePhaseDeleteSchema,
    ),
    toolDef(
      MILESTONE_TEMPLATE_CREATE_TOOL,
      `Propose making a milestone template: a saved plan of phases and milestones that projects can start from. ${TEMPLATE_FIELDS_HINT} To copy an existing project's plan use ${MILESTONE_TEMPLATE_SAVE_PLAN_TOOL}. ${NOTE}`,
      proposeTemplateCreateSchema,
    ),
    toolDef(
      MILESTONE_TEMPLATE_UPDATE_TOOL,
      `Propose changing a milestone template's name, description, phases or milestones. Phases and milestones are replaced whole, so read the template first (${MILESTONE_TEMPLATE_READ_TOOL}) and send the full new lists. ${TEMPLATE_FIELDS_HINT} ${NOTE}`,
      proposeTemplateUpdateSchema,
    ),
    toolDef(
      MILESTONE_TEMPLATE_DELETE_TOOL,
      `Propose deleting a milestone template. Plans already made from it stay. Ask first if the person has not clearly said so. ${NOTE}`,
      proposeTemplateDeleteSchema,
    ),
    toolDef(
      MILESTONE_TEMPLATE_SAVE_PLAN_TOOL,
      `Propose saving a project's plan (its phases and milestones, with their spacing, client visibility and conditions) as a milestone template. ${NOTE}`,
      proposeTemplateSavePlanSchema,
    ),
    toolDef(
      MILESTONE_TEMPLATE_APPLY_TOOL,
      `Propose adding a milestone template's phases and milestones to a project, starting on a date. Phases the project already has are reused. ${NOTE}`,
      proposeTemplateApplySchema,
    ),
  ]
}

const fail = (message: string): ProjectPlansOutcome => ({ ok: false, message })

function card(
  tool: ProjectPlansProposeToolName,
  input: { title: string; summary: string },
  rest: {
    target: string
    deepLink: string | null
    changes: ProposalChange[]
    action: ProjectPlansAction
  },
): ProjectPlansOutcome {
  return {
    ok: true,
    proposal: { tool, title: input.title, summary: input.summary, ...rest },
  }
}

interface PhaseRow {
  id: string
  name: string
  color: string | null
  position: number
}

async function projectPhases(
  client: DataClient,
  projectId: string,
): Promise<PhaseRow[]> {
  return client.list<PhaseRow>(
    'study_workstreams',
    `?project_id=eq.${encodeURIComponent(projectId)}&select=id,name,color,position&order=position.asc,name.asc`,
  )
}

function findPhase(rows: PhaseRow[], text: string): Lookup<PhaseRow> {
  const lower = text.trim().toLowerCase()

  return pick(
    rows.filter((row) => row.name.toLowerCase().includes(lower)),
    text,
    'phase in that project',
    (row) => row.name,
    (row) => row.name.toLowerCase() === lower,
  )
}

interface TemplateRow {
  id: string
  name: string
  description: string | null
  version: number
  phases: Array<{ name: string }>
  milestones: Array<{ title: string; phase?: string | null }>
}

async function findTemplate(
  client: DataClient,
  text: string,
): Promise<Lookup<TemplateRow>> {
  const rows = await client.list<TemplateRow>(
    'milestone_templates',
    `?name=ilike.${likeValue(text)}&select=id,name,description,version,phases,milestones&order=name.asc&limit=6`,
  )

  const lower = text.trim().toLowerCase()

  return pick(
    rows,
    text,
    'milestone template',
    (row) => row.name,
    (row) => row.name.toLowerCase() === lower,
  )
}

const milestoneLine = (milestone: TemplateMilestoneInput) =>
  `${milestone.title} (day ${milestone.offsetDays}${milestone.phase ? `, ${milestone.phase}` : ''})`

function checkPhases(
  phases: readonly string[],
  milestones: ReadonlyArray<{ title: string; phase?: string | null }>,
): string | null {
  const names = new Set(phases.map((phase) => phase.trim().toLowerCase()))

  if (names.size !== phases.length) return 'A phase is listed twice.'

  const stray = milestones.find(
    (milestone) =>
      milestone.phase && !names.has(milestone.phase.trim().toLowerCase()),
  )

  return stray
    ? `Milestone "${stray.title}" names phase "${stray.phase}", which is not in the phases.`
    : null
}

export async function buildProjectPlansProposal(
  name: ProjectPlansProposeToolName,
  args: ToolArguments,
  context: LabToolContext,
): Promise<ProjectPlansOutcome> {
  const { client } = context

  const milestonesOf = (projectId: string) =>
    `/projects/${projectId}/milestones`

  switch (name) {
    case PHASE_UPDATE_TOOL: {
      const parsed = parse(proposePhaseUpdateSchema, args)

      if (!parsed.ok) return fail(parsed.message)
      const input = parsed.data

      if (input.name === undefined && input.color === undefined)
        return fail('Say what changes: a new name or a colour.')
      const project = await findProject(client, input.project)

      if (!project.ok) return fail(project.message)

      const phase = findPhase(
        await projectPhases(client, project.value.id),
        input.phase,
      )

      if (!phase.ok) return fail(phase.message)
      const changes: ProposalChange[] = []

      if (input.name !== undefined)
        changes.push({
          label: 'Name',
          before: phase.value.name,
          after: input.name.trim(),
        })

      if (input.color !== undefined)
        changes.push({
          label: 'Colour',
          before: phase.value.color,
          after: input.color.trim() || 'None',
        })

      return card(name, input, {
        target: `${phase.value.name} · ${projectLabel(project.value)}`,
        deepLink: milestonesOf(project.value.id),
        changes,
        action: {
          kind: 'phase.update',
          projectId: project.value.id,
          phaseId: phase.value.id,
          name: input.name?.trim() ?? null,
          color: input.color === undefined ? null : input.color.trim(),
        },
      })
    }

    case PHASE_REORDER_TOOL: {
      const parsed = parse(proposePhaseReorderSchema, args)

      if (!parsed.ok) return fail(parsed.message)
      const input = parsed.data
      const project = await findProject(client, input.project)

      if (!project.ok) return fail(project.message)
      const rows = await projectPhases(client, project.value.id)
      const ordered: PhaseRow[] = []

      for (const wanted of input.phases) {
        const phase = findPhase(rows, wanted)

        if (!phase.ok) return fail(phase.message)

        if (ordered.some((row) => row.id === phase.value.id))
          return fail(`"${phase.value.name}" is listed twice.`)
        ordered.push(phase.value)
      }

      const rest = rows.filter(
        (row) => !ordered.some((picked) => picked.id === row.id),
      )

      return card(name, input, {
        target: projectLabel(project.value),
        deepLink: milestonesOf(project.value.id),
        changes: [
          {
            label: 'Phase order',
            before: rows.map((row) => row.name).join(', '),
            after: [...ordered, ...rest].map((row) => row.name).join(', '),
          },
        ],
        action: {
          kind: 'phase.reorder',
          projectId: project.value.id,
          phaseIds: ordered.map((row) => row.id),
        },
      })
    }

    case PHASE_DELETE_TOOL: {
      const parsed = parse(proposePhaseDeleteSchema, args)

      if (!parsed.ok) return fail(parsed.message)
      const input = parsed.data
      const project = await findProject(client, input.project)

      if (!project.ok) return fail(project.message)

      const phase = findPhase(
        await projectPhases(client, project.value.id),
        input.phase,
      )

      if (!phase.ok) return fail(phase.message)

      return card(name, input, {
        target: `${phase.value.name} · ${projectLabel(project.value)}`,
        deepLink: milestonesOf(project.value.id),
        changes: [
          { label: 'Phase', before: phase.value.name, after: 'Deleted' },
          {
            label: 'Its milestones',
            before: null,
            after: 'Kept, without a phase',
          },
        ],
        action: {
          kind: 'phase.delete',
          projectId: project.value.id,
          phaseId: phase.value.id,
        },
      })
    }

    case MILESTONE_TEMPLATE_CREATE_TOOL: {
      const parsed = parse(proposeTemplateCreateSchema, args)

      if (!parsed.ok) return fail(parsed.message)
      const input = parsed.data
      const phases = input.phases ?? []
      const problem = checkPhases(phases, input.milestones)

      if (problem) return fail(problem)

      return card(name, input, {
        target: input.name.trim(),
        deepLink: '/settings/lab/milestone-templates',
        changes: [
          { label: 'Template', before: null, after: input.name.trim() },
          ...(phases.length
            ? [{ label: 'Phases', before: null, after: phases.join(', ') }]
            : []),
          {
            label: 'Milestones',
            before: null,
            after: input.milestones.map(milestoneLine).join('; '),
          },
        ],
        action: {
          kind: 'milestone_template.create',
          workspaceId: context.workspaceId,
          name: input.name.trim(),
          description: input.description?.trim() || null,
          phases,
          milestones: input.milestones,
        },
      })
    }

    case MILESTONE_TEMPLATE_UPDATE_TOOL: {
      const parsed = parse(proposeTemplateUpdateSchema, args)

      if (!parsed.ok) return fail(parsed.message)
      const input = parsed.data
      const template = await findTemplate(client, input.template)

      if (!template.ok) return fail(template.message)
      const current = template.value

      const phases = input.phases ?? current.phases.map((phase) => phase.name)

      if (input.phases || input.milestones) {
        const problem = checkPhases(
          phases,
          input.milestones ?? current.milestones,
        )

        if (problem) return fail(problem)
      }

      const changes: ProposalChange[] = []

      if (input.name !== undefined)
        changes.push({
          label: 'Name',
          before: current.name,
          after: input.name.trim(),
        })

      if (input.description !== undefined)
        changes.push({
          label: 'Description',
          before: current.description,
          after: input.description.trim() || 'None',
        })

      if (input.phases)
        changes.push({
          label: 'Phases',
          before: current.phases.map((phase) => phase.name).join(', ') || null,
          after: input.phases.join(', ') || 'None',
        })

      if (input.milestones)
        changes.push({
          label: 'Milestones',
          before: `${current.milestones.length} milestones`,
          after: input.milestones.map(milestoneLine).join('; '),
        })

      if (changes.length === 0) return fail('Say what changes.')

      return card(name, input, {
        target: current.name,
        deepLink: `/settings/lab/milestone-templates?template=${current.id}`,
        changes,
        action: {
          kind: 'milestone_template.update',
          templateId: current.id,
          expectedVersion: current.version,
          name: input.name?.trim() ?? null,
          description:
            input.description === undefined ? null : input.description.trim(),
          phases: input.phases ?? null,
          milestones: input.milestones ?? null,
        },
      })
    }

    case MILESTONE_TEMPLATE_DELETE_TOOL: {
      const parsed = parse(proposeTemplateDeleteSchema, args)

      if (!parsed.ok) return fail(parsed.message)
      const input = parsed.data
      const template = await findTemplate(client, input.template)

      if (!template.ok) return fail(template.message)

      return card(name, input, {
        target: template.value.name,
        deepLink: '/settings/lab/milestone-templates',
        changes: [
          { label: 'Template', before: template.value.name, after: 'Deleted' },
        ],
        action: {
          kind: 'milestone_template.delete',
          templateId: template.value.id,
        },
      })
    }

    case MILESTONE_TEMPLATE_SAVE_PLAN_TOOL: {
      const parsed = parse(proposeTemplateSavePlanSchema, args)

      if (!parsed.ok) return fail(parsed.message)
      const input = parsed.data
      const project = await findProject(client, input.project, 'any')

      if (!project.ok) return fail(project.message)

      return card(name, input, {
        target: input.name.trim(),
        deepLink: '/settings/lab/milestone-templates',
        changes: [
          {
            label: 'Plan saved from',
            before: null,
            after: projectLabel(project.value),
          },
          { label: 'Template', before: null, after: input.name.trim() },
        ],
        action: {
          kind: 'milestone_template.save_plan',
          projectId: project.value.id,
          name: input.name.trim(),
          description: input.description?.trim() || null,
        },
      })
    }

    case MILESTONE_TEMPLATE_APPLY_TOOL: {
      const parsed = parse(proposeTemplateApplySchema, args)

      if (!parsed.ok) return fail(parsed.message)
      const input = parsed.data
      const template = await findTemplate(client, input.template)

      if (!template.ok) return fail(template.message)
      const project = await findProject(client, input.project)

      if (!project.ok) return fail(project.message)

      return card(name, input, {
        target: projectLabel(project.value),
        deepLink: milestonesOf(project.value.id),
        changes: [
          { label: 'Template', before: null, after: template.value.name },
          {
            label: 'Milestones added',
            before: null,
            after: String(template.value.milestones.length),
          },
          { label: 'Starts', before: null, after: input.startDate },
        ],
        action: {
          kind: 'milestone_template.apply',
          templateId: template.value.id,
          projectId: project.value.id,
          startDate: input.startDate,
        },
      })
    }
  }
}
