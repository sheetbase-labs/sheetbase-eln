import { z } from 'zod'

import type { NotebookRecord } from '#/lib/notebook-data'

export const FLAG_KEY_RE = /^[a-z][a-z0-9_-]{0,48}$/
export const INDEX_NAME_RE = /^[a-z][a-z0-9_-]{0,48}$/
export const INDEX_ENTRY_RE = /^[A-Za-z0-9_.:-]{1,100}$/
export const ACT_ACTION_RE = /^[a-z][a-z0-9_]{1,80}$/
export const STORE_KEY_RE = /^[A-Za-z0-9_.:/-]{1,200}$/
export const MAX_ACTS = 10
export const MAX_STORE_WRITES = 10

export const SIGN_OFF_ROLES = [
  'owner',
  'admin',
  'member',
  'steward',
  'scientist',
  'analyst',
  'reviewer',
  'viewer',
] as const

export interface RecordSnapshot {
  id: string | null
  identifier: string | null
  kind: string
  title: string
  status: string
  tags: string[]
  properties: NotebookRecord['properties']
  custom_fields: NonNullable<NotebookRecord['customFields']>
  project_id: string | null
}

const objectOfValues = z.record(z.string(), z.json())

export const fieldFill = z.strictObject({
  custom_fields: objectOfValues.optional(),
  properties: objectOfValues.optional(),
  tags: z.array(z.string().min(1)).optional(),
})

export type FieldFill = z.infer<typeof fieldFill>

export const beforeAnswer = z.strictObject({
  refuse: z.string().min(1).optional(),

  warn: z.string().min(1).optional(),
  set: fieldFill.optional(),
})

export type BeforeAnswer = z.infer<typeof beforeAnswer>

export const afterAnswer = z.strictObject({
  notes: z
    .array(
      z.strictObject({
        title: z.string().min(1).max(120),
        body: z.string().max(500).optional(),
      }),
    )
    .max(5)
    .optional(),

  summary: z.string().optional(),
  index: z
    .array(
      z
        .strictObject({
          index: z.string().regex(INDEX_NAME_RE),

          entry: z.string().regex(INDEX_ENTRY_RE).optional(),
          text: z.string().optional(),
          vector: z.array(z.number().finite()).min(1).optional(),
        })
        .refine((entry) => entry.text !== undefined || entry.vector, {
          message: 'an index entry needs text, a vector or both',
        }),
    )
    .optional(),
  flags: z
    .array(
      z.strictObject({
        key: z.string().regex(FLAG_KEY_RE),
        title: z.string().min(1),
        message: z.string().optional(),
      }),
    )
    .optional(),
  clear: z.array(z.string().regex(FLAG_KEY_RE)).optional(),
  sign_off: z
    .array(
      z.strictObject({
        key: z.string().regex(FLAG_KEY_RE),
        title: z.string().min(1),
        message: z.string().optional(),
        roles: z.array(z.enum(SIGN_OFF_ROLES)).min(1),
        approvals: z.number().int().min(1).optional(),
        independent: z.boolean().optional(),
      }),
    )
    .optional(),
  changes: z
    .array(
      z.strictObject({
        record: z.string().uuid().optional(),
        set: fieldFill,
      }),
    )
    .optional(),
  acts: z
    .array(
      z.strictObject({
        key: z.string().regex(FLAG_KEY_RE),
        action: z.string().regex(ACT_ACTION_RE),
        arguments: z.record(z.string(), z.json()).default({}),
      }),
    )
    .max(MAX_ACTS)
    .refine(
      (acts) => new Set(acts.map((act) => act.key)).size === acts.length,
      { message: 'each act needs its own key' },
    )
    .optional(),
  store: z
    .array(
      z
        .strictObject({
          key: z.string().regex(STORE_KEY_RE),
          value: z.json().optional(),
          remove: z.literal(true).optional(),
        })
        .refine((entry) => (entry.value === undefined) !== !entry.remove, {
          message: 'a store entry has a value or remove, not both',
        }),
    )
    .max(MAX_STORE_WRITES)
    .optional(),
})

export type AfterAnswer = z.infer<typeof afterAnswer>

export function applyFill(
  record: RecordSnapshot,
  fill: FieldFill | undefined,
): RecordSnapshot {
  if (!fill) return record

  return {
    ...record,
    custom_fields: { ...record.custom_fields, ...fill.custom_fields },
    properties: { ...record.properties, ...fill.properties },
    tags: fill.tags ?? record.tags,
  }
}

export function mergeFill(
  first: FieldFill | undefined,
  second: FieldFill | undefined,
): FieldFill | undefined {
  if (!first) return second

  if (!second) return first

  const merged: FieldFill = {}

  if (first.custom_fields || second.custom_fields)
    merged.custom_fields = { ...first.custom_fields, ...second.custom_fields }

  if (first.properties || second.properties)
    merged.properties = { ...first.properties, ...second.properties }
  const tags = second.tags ?? first.tags

  if (tags) merged.tags = tags

  return merged
}
