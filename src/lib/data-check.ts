import { z } from 'zod'

import type { DataClient } from './data-client'
import type { JsonObject } from './workspace-admin'

export const DATA_CHECKS = [
  'unit_in_name',
  'no_description',
  'text_should_link',
  'share_choices',
] as const

export type DataCheckKey = (typeof DATA_CHECKS)[number]

const findingSchema = z.object({
  key: z.string(),
  check: z.enum(DATA_CHECKS),
  subject_kind: z.enum(['model_field', 'dataset_column']),
  subject_id: z.uuid(),
  model_key: z.string(),
  model_ref: z.string(),
  model_name: z.string(),
  field_name: z.string(),
  field_label: z.string(),
  message: z.string(),
  suggestion: z.string().nullable(),
  known_unit: z.boolean().nullable(),
  draft_version: z.number().int().nullable(),
  goes_to_draft: z.boolean(),
  field_type: z.string().nullable().default(null),
  dismissed: z.boolean(),
})

const recentFixSchema = z.object({
  id: z.uuid(),
  check: z.enum(DATA_CHECKS),
  subject_id: z.uuid(),
  model_key: z.string(),
  model_name: z.string(),
  field_label: z.string(),
  before: z.record(z.string(), z.json()),
  after: z.record(z.string(), z.json()),
  model_version: z.number().int().nullable(),
})

export type DataCheckRecentFix = z.infer<typeof recentFixSchema>

export const dataCheckReportSchema = z.object({
  findings: z.array(findingSchema),
  recent_fixes: z.array(recentFixSchema).default([]),
  open: z.number().int(),
  in_draft: z.number().int(),
  dismissed: z.number().int(),
  summary: z.object({
    fields_checked: z.number().int(),
    numbers: z.number().int(),
    numbers_with_unit: z.number().int(),
    described: z.number().int(),
  }),
})

export type DataCheckFinding = z.infer<typeof findingSchema>

export type DataCheckReport = z.infer<typeof dataCheckReportSchema>

const fixSchema = z.object({
  id: z.uuid(),
  check_key: z.enum(DATA_CHECKS),
  subject_id: z.uuid(),
  before: z.record(z.string(), z.unknown()),
  after: z.record(z.string(), z.unknown()),
  model_version: z.number().int().nullable(),
  undone_at: z.string().nullable(),
})

export type DataCheckFix = z.infer<typeof fixSchema>

export const dataCheckKeys = {
  all: (workspaceId: string) => ['data-check', workspaceId] as const,
}

export async function fetchDataCheck(
  client: DataClient,
): Promise<DataCheckReport> {
  return dataCheckReportSchema.parse(await client.rpc('data_check_report', {}))
}

export async function applyDataCheckFix(
  client: DataClient,
  input: { check: DataCheckKey; fieldId: string; value?: string },
): Promise<DataCheckFix> {
  const args: JsonObject = { p_check: input.check, p_subject_id: input.fieldId }

  if (input.value) args.p_value = input.value

  return fixSchema.parse(await client.rpc('apply_data_check_fix', args))
}

export async function undoDataCheckFix(
  client: DataClient,
  fixId: string,
): Promise<void> {
  await client.rpc('undo_data_check_fix', { p_fix_id: fixId })
}

export async function setDataCheckDismissed(
  client: DataClient,
  input: { check: DataCheckKey; fieldId: string; dismissed: boolean },
): Promise<void> {
  await client.rpc(
    input.dismissed ? 'dismiss_data_check' : 'restore_data_check',
    { p_check: input.check, p_subject_id: input.fieldId },
  )
}

// The unit a number field's name already carries, as the database reads it:
// the last bracket group, one word long, with a letter, %, ° or µ in it.
// internal.data_check_unit_in_label is the same rule; a test keeps them equal.
export function unitInLabel(label: string): string | null {
  const match = /[([]\s*([^()[\]\s]{1,20})\s*[)\]]\s*$/.exec(label)
  const unit = match?.[1]

  return unit && /[\p{L}%°µ]/u.test(unit) ? unit : null
}

export function labelWithoutUnit(label: string): string {
  return unitInLabel(label)
    ? label.replace(/\s*[([][^()[\]]*[)\]]\s*$/, '').trim()
    : label.trim()
}

export const NUMBER_TYPES: readonly string[] = ['integer', 'decimal']

// What to offer while someone names a number field: set the unit it holds.
export function unitHintFor(
  label: string,
  logicalType: string,
  unit: string | null | undefined,
): string | null {
  if (!NUMBER_TYPES.includes(logicalType) || unit) return null

  return unitInLabel(label)
}

const unitSchema = z.union([
  z.string(),
  z.object({ symbol: z.string().optional() }).transform((u) => u.symbol ?? ''),
])

// A field's unit is stored as a symbol or as `{ symbol }`; this reads either.
export function unitSymbol(
  unit: string | { symbol?: string } | null | undefined,
): string | null {
  const parsed = unitSchema.safeParse(unit)

  if (!parsed.success) return null

  return parsed.data || null
}
