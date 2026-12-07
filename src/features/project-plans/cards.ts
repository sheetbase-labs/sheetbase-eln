import { z } from 'zod'

import type {
  MILESTONE_TEMPLATE_APPLY_TOOL,
  MILESTONE_TEMPLATE_CREATE_TOOL,
  MILESTONE_TEMPLATE_DELETE_TOOL,
  MILESTONE_TEMPLATE_SAVE_PLAN_TOOL,
  MILESTONE_TEMPLATE_UPDATE_TOOL,
  PHASE_DELETE_TOOL,
  PHASE_REORDER_TOOL,
  PHASE_UPDATE_TOOL,
} from './operations'
import {
  MILESTONE_TEMPLATE_READ_TOOL,
  PROJECT_PLAN_OPERATIONS,
} from './operations'
import { assistantToolsFrom } from '#/lib/operations/descriptor'

export const PROJECT_PLANS_PROPOSE_TOOL_NAMES: readonly string[] =
  assistantToolsFrom(PROJECT_PLAN_OPERATIONS, 'propose')

export type ProjectPlansProposeToolName =
  | typeof PHASE_UPDATE_TOOL
  | typeof PHASE_REORDER_TOOL
  | typeof PHASE_DELETE_TOOL
  | typeof MILESTONE_TEMPLATE_CREATE_TOOL
  | typeof MILESTONE_TEMPLATE_UPDATE_TOOL
  | typeof MILESTONE_TEMPLATE_DELETE_TOOL
  | typeof MILESTONE_TEMPLATE_SAVE_PLAN_TOOL
  | typeof MILESTONE_TEMPLATE_APPLY_TOOL

export const PROJECT_PLANS_READ_TOOL_NAMES = [
  MILESTONE_TEMPLATE_READ_TOOL,
] as const

const title = z.string().min(1).max(120)
const summary = z.string().min(1).max(400)

const projectRef = z
  .string()
  .min(1)
  .max(200)
  .describe('The project, by name, key or ID such as PRJ-3.')

const phaseRef = z
  .string()
  .min(1)
  .max(200)
  .describe('The phase, by its name in that project.')

const templateRef = z
  .string()
  .min(1)
  .max(120)
  .describe('The milestone template, by name.')

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .describe('A date, YYYY-MM-DD.')

export const templatePhaseSchema = z.string().min(1).max(200)

export const templateMilestoneSchema = z.strictObject({
  title: z.string().min(1).max(200),
  offsetDays: z
    .number()
    .int()
    .min(0)
    .max(3650)
    .describe('Days after the start date it is due.'),
  phase: z
    .string()
    .max(200)
    .optional()
    .describe('The name of one of the template’s phases.'),
  clientVisible: z
    .boolean()
    .optional()
    .describe('Whether the client sees it once the plan is made.'),
  description: z.string().max(2000).optional(),
  conditions: z
    .array(z.string().min(1).max(200))
    .max(50)
    .optional()
    .describe('What must be met before it is done.'),
})

export type TemplateMilestoneInput = z.infer<typeof templateMilestoneSchema>

const templatePhases = z
  .array(templatePhaseSchema)
  .max(50)
  .describe('The phase names, in timeline order.')

const templateMilestones = z.array(templateMilestoneSchema).min(1).max(200)

export const proposePhaseUpdateSchema = z.strictObject({
  title,
  summary,
  project: projectRef,
  phase: phaseRef,
  name: z.string().min(1).max(200).optional().describe('The new name.'),
  color: z
    .string()
    .max(32)
    .optional()
    .describe('A colour such as #2f6fd0; empty clears it.'),
})

export const proposePhaseReorderSchema = z.strictObject({
  title,
  summary,
  project: projectRef,
  phases: z
    .array(phaseRef)
    .min(1)
    .max(50)
    .describe('Phase names, first to last. Any left out follow them.'),
})

export const proposePhaseDeleteSchema = z.strictObject({
  title,
  summary,
  project: projectRef,
  phase: phaseRef,
})

export const proposeTemplateCreateSchema = z.strictObject({
  title,
  summary,
  name: z.string().min(1).max(120).describe('The template’s name.'),
  description: z.string().max(2000).optional(),
  phases: templatePhases.optional(),
  milestones: templateMilestones,
})

export const proposeTemplateUpdateSchema = z.strictObject({
  title,
  summary,
  template: templateRef,
  name: z.string().min(1).max(120).optional().describe('The new name.'),
  description: z.string().max(2000).optional(),
  phases: templatePhases
    .optional()
    .describe('All the phases, replacing the current ones.'),
  milestones: templateMilestones
    .optional()
    .describe('All the milestones, replacing the current ones.'),
})

export const proposeTemplateDeleteSchema = z.strictObject({
  title,
  summary,
  template: templateRef,
})

export const proposeTemplateSavePlanSchema = z.strictObject({
  title,
  summary,
  project: projectRef.describe('The project whose plan is saved.'),
  name: z.string().min(1).max(120).describe('The template’s name.'),
  description: z.string().max(2000).optional(),
})

export const proposeTemplateApplySchema = z.strictObject({
  title,
  summary,
  template: templateRef,
  project: projectRef.describe('The project the plan goes into.'),
  startDate: date.describe('The day the plan starts.'),
})

export type ProjectPlansAction =
  | {
      kind: 'phase.update'
      projectId: string
      phaseId: string
      name: string | null
      color: string | null
    }
  | { kind: 'phase.reorder'; projectId: string; phaseIds: string[] }
  | { kind: 'phase.delete'; projectId: string; phaseId: string }
  | {
      kind: 'milestone_template.create'
      workspaceId: string
      name: string
      description: string | null
      phases: string[]
      milestones: TemplateMilestoneInput[]
    }
  | {
      kind: 'milestone_template.update'
      templateId: string
      expectedVersion: number
      name: string | null
      description: string | null
      phases: string[] | null
      milestones: TemplateMilestoneInput[] | null
    }
  | { kind: 'milestone_template.delete'; templateId: string }
  | {
      kind: 'milestone_template.save_plan'
      projectId: string
      name: string
      description: string | null
    }
  | {
      kind: 'milestone_template.apply'
      templateId: string
      projectId: string
      startDate: string
    }

export type ProjectPlansActionKind = ProjectPlansAction['kind']

const KINDS: readonly string[] = [
  'phase.update',
  'phase.reorder',
  'phase.delete',
  'milestone_template.create',
  'milestone_template.update',
  'milestone_template.delete',
  'milestone_template.save_plan',
  'milestone_template.apply',
]

export function isProjectPlansAction(action: {
  kind: string
}): action is ProjectPlansAction {
  return KINDS.includes(action.kind)
}
