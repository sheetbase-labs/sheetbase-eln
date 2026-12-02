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

/** Where a category sits on the way to done, as `internal.workflow_category_rank` has it. */
const CATEGORY_RANK: Record<StatusCategory, number> = {
  not_started: 0,
  active: 1,
  in_review: 2,
  done: 3,
  cancelled: 3,
}

/** Whether moving between two categories goes back, which asks for a reason. */
export function movesBackwards(
  from: StatusCategory | null,
  to: StatusCategory,
): boolean {
  return from !== null && CATEGORY_RANK[to] < CATEGORY_RANK[from]
}

export interface StatusGroup {
  category: StatusCategory
  statuses: WorkflowStatus[]
}

/** A workflow's statuses grouped by category, in category order, each group in position order. */
export function groupStatuses(
  workflow: Pick<RecordWorkflow, 'statuses'>,
): StatusGroup[] {
  return STATUS_CATEGORIES.flatMap((category) => {
    const statuses = workflow.statuses
      .filter((s) => s.category === category)
      .sort((a, b) => a.position - b.position)

    return statuses.length > 0 ? [{ category, statuses }] : []
  })
}

/** Moves a record to another status of its workflow; the database enforces the rules. */
export async function moveRecord(
  client: Pick<DataClient, 'rpc'>,
  input: {
    recordId: string
    status: string
    expectedMetadataVersion: number
    reason?: string | null
  },
): Promise<void> {
  await client.rpc('move_record', {
    p_record_id: input.recordId,
    p_to_status: input.status,
    p_expected_metadata_version: input.expectedMetadataVersion,
    p_reason: input.reason?.trim() || null,
  })
}

const storedStatusSchema = z.object({
  key: z.string(),
  label: z.string(),
  category: z.enum(STATUS_CATEGORIES),
  position: z.number().int(),
  set_by: z.enum(STATUS_SET_BY).nullable().optional(),
})

const storedWorkflowSchema = z.object({
  kind: z.string().nullable(),
  record_workflow_statuses: z.array(storedStatusSchema),
})

export type StoredWorkflow = z.infer<typeof storedWorkflowSchema>

/**
 * The workflows a lab wrote, with their statuses, so every list and header can
 * word and ring a status the way the lab does. Built-in workflows are not
 * stored: they read as they always have.
 */
export async function fetchStoredWorkflows(
  client: Pick<DataClient, 'list'>,
): Promise<StoredWorkflow[]> {
  const rows = await client.list<unknown>(
    'record_workflows',
    '?select=kind,record_workflow_statuses(key,label,category,position,set_by)',
  )

  return z.array(storedWorkflowSchema).parse(rows)
}

/**
 * The moves a built-in workflow has always allowed by hand, as the database
 * decides them (`set_experiment_status`, `transition_record_status`). A kind
 * not listed moves anywhere in its workflow.
 */
const BUILT_IN_MOVES = {
  experiment: {
    in_progress: ['on_hold', 'completed'],
    on_hold: ['in_progress'],
    returned: ['in_progress'],
    approved: ['in_progress'],
    completed: ['in_progress'],
  },
  protocol_template: {
    draft: ['active', 'under_review'],
    under_review: ['active', 'draft'],
    active: ['draft'],
  },
  notebook_template: {
    draft: ['validated'],
    validated: ['draft'],
  },
} as const satisfies Record<string, Record<string, readonly string[]>>

/** Whether a person may move a record from one status to another by hand. */
export function builtInMoveAllowed(
  workflow: Pick<RecordWorkflow, 'source'>,
  kind: string,
  from: string,
  to: string,
): boolean {
  if (workflow.source !== 'built_in') return true

  if (!Object.hasOwn(BUILT_IN_MOVES, kind)) return true

  // SAFETY: the own-key check establishes membership in the literal table.
  const table: Record<string, readonly string[]> =
    BUILT_IN_MOVES[kind as keyof typeof BUILT_IN_MOVES]

  return (table[from] ?? []).includes(to)
}

// ---------------------------------------------------------------------------
// Changing workflows (Settings → Workflows, the API, the assistant)
// ---------------------------------------------------------------------------

export const RECORD_WORKFLOW_FIELDS = [
  'assignee',
  'reviewer',
  'project',
  'planned_end',
] as const

export type RecordWorkflowField = (typeof RECORD_WORKFLOW_FIELDS)[number]

/** The three starting points a kind can be given. */
export const WORKFLOW_PRESET_NAMES = [
  'simple',
  'reviewed',
  'regulated',
] as const

export type WorkflowPresetName = (typeof WORKFLOW_PRESET_NAMES)[number]

export const OVERVIEW_ALL = 'default'

const overviewKindSchema = z.object({
  kind: z.string(),
  label: z.string(),
  source: z.enum(['kind', 'workspace', 'built_in']),
  preset: z.enum(WORKFLOW_PRESETS),
  statusCount: z.number().int(),
  records: z.number().int(),
})

export const workflowOverviewSchema = z.object({
  level: z.enum(['view', 'manage']),
  canManage: z.boolean(),
  regulatedLab: z.boolean(),
  default: recordWorkflowSchema
    .omit({ canManage: true, kind: true })
    .extend({ kind: z.string().nullable() })
    .nullable(),
  kinds: z.array(overviewKindSchema),
})

export type WorkflowOverview = z.infer<typeof workflowOverviewSchema>

const moveSchema = z.object({
  from: z.string(),
  to: z.string(),
  count: z.number().int(),
  fromLabel: z.string().optional(),
  toLabel: z.string().optional(),
})

export type WorkflowMove = z.infer<typeof moveSchema>

export const workflowPreviewSchema = z.object({
  kind: z.string().nullable(),
  preset: z.string().nullable(),
  workflow: z
    .object({
      statuses: z.array(statusSchema),
      needsReview: z.boolean(),
      needsSignature: z.boolean(),
    })
    .loose()
    .nullable(),
  counts: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      category: z.enum(STATUS_CATEGORIES),
      count: z.number().int(),
    }),
  ),
  moves: z.array(moveSchema),
  needsReason: z.boolean(),
})

export type WorkflowPreview = z.infer<typeof workflowPreviewSchema>

const writtenSchema = z
  .object({
    recordsMoved: z.number().int(),
    moves: z.array(moveSchema),
    version: z.number().int().optional(),
  })
  .loose()

export type WorkflowWritten = z.infer<typeof writtenSchema>

export const workflowKeys = {
  overview: ['record-workflows', 'overview'] as const,
  preview: (kind: string | null, preset: string | null) =>
    ['record-workflows', 'preview', kind, preset] as const,
}

export async function fetchWorkflowOverview(
  client: DataClient,
): Promise<WorkflowOverview> {
  return workflowOverviewSchema.parse(
    await client.rpc('record_workflow_overview', {}),
  )
}

export async function fetchWorkflowPreview(
  client: DataClient,
  kind: string | null,
  preset: WorkflowPresetName | null,
): Promise<WorkflowPreview> {
  return workflowPreviewSchema.parse(
    await client.rpc('record_workflow_preview', {
      p_kind: kind,
      p_preset: preset,
    }),
  )
}

/** What a save sends: the statuses in order and the rules. */
export interface WorkflowPayload {
  statuses: {
    key?: string
    label: string
    category: StatusCategory
    isInitial?: boolean
    setBy?: (typeof STATUS_SET_BY)[number] | null
  }[]
  needsReview: boolean
  needsSignature: boolean
  reasonWhenBackwards: boolean
  requiredFields: string[]
  movedBy: 'editors' | 'owner_assignee'
}

export async function saveRecordWorkflow(
  client: DataClient,
  kind: string | null,
  workflow: WorkflowPayload,
  options: {
    expectedVersion?: number | null
    remap?: Record<string, string> | null
    reason?: string | null
  } = {},
): Promise<WorkflowWritten> {
  return writtenSchema.parse(
    await client.rpc('save_record_workflow', {
      p_kind: kind,
      p_workflow: workflow,
      p_expected_version: options.expectedVersion ?? null,
      p_remap: options.remap ?? null,
      p_reason: options.reason ?? null,
    }),
  )
}

export async function applyRecordWorkflowPreset(
  client: DataClient,
  kind: string | null,
  preset: WorkflowPresetName,
  options: {
    remap?: Record<string, string> | null
    reason?: string | null
  } = {},
): Promise<WorkflowWritten> {
  return writtenSchema.parse(
    await client.rpc('apply_record_workflow_preset', {
      p_kind: kind,
      p_preset: preset,
      p_remap: options.remap ?? null,
      p_reason: options.reason ?? null,
    }),
  )
}

export async function removeRecordWorkflow(
  client: DataClient,
  kind: string,
  options: {
    remap?: Record<string, string> | null
    reason?: string | null
  } = {},
): Promise<WorkflowWritten> {
  return writtenSchema.parse(
    await client.rpc('remove_record_workflow', {
      p_kind: kind,
      p_remap: options.remap ?? null,
      p_reason: options.reason ?? null,
    }),
  )
}

/**
 * What finishing means in a lab's own workflow: whether work reaches done only
 * through review, and the first done status that no review, approval or
 * signature alone sets (what a plain Finish moves to). Null for a built-in
 * workflow, whose words and moves have not changed.
 */
export function customFinish(
  workflow:
    | Pick<RecordWorkflow, 'source' | 'needsReview' | 'statuses'>
    | null
    | undefined,
): { needsReview: boolean; finishStatus: string | null } | null {
  if (!workflow || workflow.source === 'built_in') return null

  const finish = [...workflow.statuses]
    .filter((s) => s.category === 'done' && s.setBy === null)
    .sort((a, b) => a.position - b.position)
    .at(0)

  return {
    needsReview: workflow.needsReview,
    finishStatus: workflow.needsReview ? null : (finish?.key ?? null),
  }
}
