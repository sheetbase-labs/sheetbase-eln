import { z } from 'zod'

import { assistantToolsFrom } from '#/lib/operations/descriptor'
import {
  RECORD_WORKFLOW_FIELDS,
  STATUS_CATEGORIES,
  WORKFLOW_PRESET_NAMES,
} from '#/lib/record-workflows'
import type { WorkflowPayload } from '#/lib/record-workflows'

import { RECORD_MOVE_TOOL, RECORD_WORKFLOW_OPERATIONS } from './operations'
import type {
  RECORD_WORKFLOW_CHANGE_TOOL,
  RECORD_WORKFLOW_PRESET_TOOL,
  RECORD_WORKFLOW_RESET_TOOL,
} from './operations'

/**
 * Workflow cards for the assistant: change a kind's statuses and rules, start
 * it from a preset, hand it back to the workspace default. Every one is a
 * card: nothing is saved until the person presses its button, which calls the
 * ordinary RPC in their own session, so the Workflows setting and the
 * regulated-lab guard apply to them as to anyone.
 */
export const WORKFLOW_SETTINGS_TOOL_NAMES: readonly string[] =
  assistantToolsFrom(RECORD_WORKFLOW_OPERATIONS, 'propose').filter(
    (name) => name !== RECORD_MOVE_TOOL,
  )

export type WorkflowSettingsToolName =
  | typeof RECORD_WORKFLOW_CHANGE_TOOL
  | typeof RECORD_WORKFLOW_PRESET_TOOL
  | typeof RECORD_WORKFLOW_RESET_TOOL

const title = z.string().min(1).max(120)
const summary = z.string().min(1).max(400)

const kind = z
  .string()
  .min(1)
  .max(80)
  .describe(
    'The record kind, such as experiment or report, or "default" for the workspace default that kinds without their own follow.',
  )

const reason = z
  .string()
  .max(300)
  .optional()
  .describe(
    'Why, in the person’s words. Required when the change takes review or electronic signatures away from a regulated lab: only an admin can do that and the reason goes in the audit log.',
  )

const name = z.string().min(1).max(60)

const category = z.enum(STATUS_CATEGORIES)

export const proposeRecordWorkflowChangeSchema = z.strictObject({
  title,
  summary,
  kind,
  addStatuses: z
    .array(z.strictObject({ name, category }))
    .max(10)
    .optional()
    .describe('Statuses to add, each in one of the five categories.'),
  renameStatuses: z
    .array(z.strictObject({ from: name, to: name }))
    .max(10)
    .optional()
    .describe('Statuses to rename, by their current name.'),
  moveStatuses: z
    .array(z.strictObject({ name, category }))
    .max(10)
    .optional()
    .describe('Statuses to put in another category.'),
  removeStatuses: z
    .array(
      z.strictObject({
        name,
        moveRecordsTo: name
          .optional()
          .describe(
            'The status its records move to; defaults to another status in the same category.',
          ),
      }),
    )
    .max(10)
    .optional()
    .describe('Statuses to remove. Their records move in the same step.'),
  needsReview: z.boolean().optional(),
  needsSignature: z.boolean().optional(),
  reasonWhenBackwards: z.boolean().optional(),
  requiredFields: z
    .array(z.enum(RECORD_WORKFLOW_FIELDS))
    .optional()
    .describe('Fields to fill in before work starts; the full list.'),
  movedBy: z.enum(['editors', 'owner_assignee']).optional(),
  reason,
})

export const proposeRecordWorkflowPresetSchema = z.strictObject({
  title,
  summary,
  kind,
  preset: z
    .enum(WORKFLOW_PRESET_NAMES)
    .describe(
      'simple: work starts and finishes, no review. reviewed: someone else approves. regulated: review, then an electronic signature that locks the record.',
    ),
  reason,
})

export const proposeRecordWorkflowResetSchema = z.strictObject({
  title,
  summary,
  kind: z
    .string()
    .min(1)
    .max(80)
    .describe('The record kind that goes back to the workspace default.'),
  reason,
})

export type WorkflowSettingsAction =
  | {
      kind: 'record_workflow.change'
      workflowKind: string | null
      payload: WorkflowPayload
      expectedVersion: number
      remap: Record<string, string> | null
      reason: string | null
    }
  | {
      kind: 'record_workflow.preset'
      workflowKind: string | null
      preset: (typeof WORKFLOW_PRESET_NAMES)[number]
      reason: string | null
    }
  | {
      kind: 'record_workflow.use_default'
      workflowKind: string
      reason: string | null
    }

const KINDS: readonly string[] = [
  'record_workflow.change',
  'record_workflow.preset',
  'record_workflow.use_default',
]

export function isWorkflowSettingsAction(action: {
  kind: string
}): action is WorkflowSettingsAction {
  return KINDS.includes(action.kind)
}
