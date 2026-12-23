import { z } from 'zod'

import { DATA_CHECKS } from '#/lib/data-check'
import type { DataCheckKey } from '#/lib/data-check'
import { assistantToolsFrom } from '#/lib/operations/descriptor'

import { DATA_CHECK_OPERATIONS } from './operations'
import type {
  DATA_CHECK_DISMISS_TOOL,
  DATA_CHECK_FIX_TOOL,
  DATA_CHECK_RESTORE_TOOL,
  DATA_CHECK_UNDO_TOOL,
} from './operations'

export const DATA_CHECK_PROPOSE_TOOL_NAMES: readonly string[] =
  assistantToolsFrom(DATA_CHECK_OPERATIONS, 'propose')

export type DataCheckProposeToolName =
  | typeof DATA_CHECK_FIX_TOOL
  | typeof DATA_CHECK_UNDO_TOOL
  | typeof DATA_CHECK_DISMISS_TOOL
  | typeof DATA_CHECK_RESTORE_TOOL

const title = z.string().min(1).max(120)
const summary = z.string().min(1).max(400)

const model = z
  .string()
  .min(1)
  .max(200)
  .describe('The record type or dataset schema, by its name or key.')

const field = z
  .string()
  .min(1)
  .max(200)
  .describe('The field, by its label or name.')

const check = z
  .enum(DATA_CHECKS)
  .describe(
    '`unit_in_name`: a unit written only in a number field’s name. `no_description`: a field that never says what it means. `text_should_link`: a text field named after a record type, which could link to it. `share_choices`: a species, tissue, cell type, cell line, strain or organism field that could use a shared list.',
  )

export const proposeDataCheckFixSchema = z.strictObject({
  title,
  summary,
  check,
  model,
  field,
  value: z
    .string()
    .max(400)
    .optional()
    .describe(
      'For `no_description`: what the field means, in a sentence. For `unit_in_name`: the unit, if not the one in the name. For `text_should_link`: the record type to link to, if not the one in the name.',
    ),
})

export const proposeDataCheckUndoSchema = z.strictObject({
  title,
  summary,
  model,
  field,
})

export const proposeDataCheckDismissSchema = z.strictObject({
  title,
  summary,
  check,
  model,
  field,
})

export const proposeDataCheckRestoreSchema = proposeDataCheckDismissSchema

export type DataCheckAction =
  | {
      kind: 'data_check.fix'
      check: DataCheckKey
      fieldId: string
      value: string | null
    }
  | { kind: 'data_check.undo'; fixId: string }
  | {
      kind: 'data_check.dismiss'
      check: DataCheckKey
      fieldId: string
    }
  | {
      kind: 'data_check.restore'
      check: DataCheckKey
      fieldId: string
    }

const KINDS: readonly string[] = [
  'data_check.fix',
  'data_check.undo',
  'data_check.dismiss',
  'data_check.restore',
]

export function isDataCheckAction(action: {
  kind: string
}): action is DataCheckAction {
  return KINDS.includes(action.kind)
}
