/**
 * Record workflows: the statuses a kind of record moves through in a
 * workspace, each in one of five fixed categories, and the rules before a
 * record is done.
 *
 * The database is authoritative (`api.record_workflow`, `api.status_category`
 * on a record). A lab names its own statuses, so code that needs to know what
 * a status means asks for its category, never for a key such as `approved`.
 */
import { z } from 'zod'

import type { Tone } from '#/components/ui/status'
import type { DataClient } from '#/lib/data-client'

export const STATUS_CATEGORIES = [
  'not_started',
  'active',
  'in_review',
  'done',
  'cancelled',
] as const

export type StatusCategory = (typeof STATUS_CATEGORIES)[number]

/** The ring a category draws when a status has no tone of its own. */
export const CATEGORY_TONES: Record<StatusCategory, Tone> = {
  not_started: 'draft',
  active: 'progress',
  in_review: 'review',
  done: 'ok',
  cancelled: 'stored',
}

/** Kinds whose status describes the stock or the file, not the work. */
const KINDS_WITHOUT_WORKFLOW: ReadonlySet<string> = new Set([
  'sample',
  'material',
  'file',
])

export function kindHasWorkflow(kind: string | null | undefined): boolean {
  return Boolean(kind) && !KINDS_WITHOUT_WORKFLOW.has(kind ?? '')
}

export const WORKFLOW_PRESETS = [
  'simple',
  'reviewed',
  'regulated',
  'custom',
] as const

/** What alone may put a record in a status. */
export const STATUS_SET_BY = [
  'review',
  'return',
  'approval',
  'signature',
] as const

const statusSchema = z.object({
  key: z.string(),
  label: z.string(),
  category: z.enum(STATUS_CATEGORIES),
  position: z.number().int(),
  isInitial: z.boolean(),
  setBy: z.enum(STATUS_SET_BY).nullable(),
})

export type WorkflowStatus = z.infer<typeof statusSchema>

export const recordWorkflowSchema = z.object({
  id: z.string().nullable(),
  kind: z.string(),
  source: z.enum(['kind', 'workspace', 'built_in']),
  preset: z.enum(WORKFLOW_PRESETS),
  needsReview: z.boolean(),
  needsSignature: z.boolean(),
  reasonWhenBackwards: z.boolean(),
  requiredFields: z.array(z.string()),
  movedBy: z.enum(['editors', 'owner_assignee']),
  version: z.number().int(),
  statuses: z.array(statusSchema),
  canManage: z.boolean(),
})

export type RecordWorkflow = z.infer<typeof recordWorkflowSchema>

export const recordWorkflowKeys = {
  all: ['record-workflows'] as const,
  kind: (kind: string) => ['record-workflows', kind] as const,
}

/** The workflow a kind follows in the current workspace. */
export async function fetchRecordWorkflow(
  client: DataClient,
  kind: string,
): Promise<RecordWorkflow> {
  return recordWorkflowSchema.parse(
    await client.rpc('record_workflow', { p_kind: kind }),
  )
}

/**
 * The category a stored key means when no workflow names it, as
 * `internal.builtin_status_category` decides. Keep the two in step.
 */
const BUILT_IN_CATEGORIES = {
  draft: 'not_started',
  planned: 'not_started',
  scheduled: 'not_started',
  not_started: 'not_started',
  requested: 'not_started',
  pending: 'not_started',
  to_do: 'not_started',
  todo: 'not_started',
  in_progress: 'active',
  on_hold: 'active',
  returned: 'active',
  changes_requested: 'active',
  active: 'active',
  open: 'active',
  running: 'active',
  paused: 'active',
  accepted: 'active',
  blocked: 'active',
  in_review: 'in_review',
  under_review: 'in_review',
  review: 'in_review',
  submitted: 'in_review',
  awaiting_signature: 'in_review',
  approved: 'done',
  completed: 'done',
  complete: 'done',
  done: 'done',
  published: 'done',
  validated: 'done',
  effective: 'done',
  signed: 'done',
  closed: 'done',
  released: 'done',
  archived: 'done',
  cancelled: 'cancelled',
  canceled: 'cancelled',
  declined: 'cancelled',
  rejected: 'cancelled',
  abandoned: 'cancelled',
  retired: 'cancelled',
  superseded: 'cancelled',
} satisfies Record<string, StatusCategory>

/**
 * The category of a record's status: the workflow's own when it names the
 * key, else the built-in meaning, else active. Null for kinds with no
 * workflow (samples, materials, files).
 */
export function statusCategory(
  kind: string,
  status: string,
  workflow?: Pick<RecordWorkflow, 'statuses'> | null,
): StatusCategory | null {
  if (!kindHasWorkflow(kind)) return null

  const named = workflow?.statuses.find((s) => s.key === status)

  if (named) return named.category

  if (kind === 'protocol_template' && status === 'active') return 'done'

  const key = status.trim().toLowerCase()

  return Object.hasOwn(BUILT_IN_CATEGORIES, key)
    ? // SAFETY: the own-key check establishes membership in the literal map.
      BUILT_IN_CATEGORIES[key as keyof typeof BUILT_IN_CATEGORIES]
    : 'active'
}
