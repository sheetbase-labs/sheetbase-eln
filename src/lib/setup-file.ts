import { z } from 'zod'

import { DataClientError } from './data-client'
import type { DataClient } from './data-client'
import type { JsonObject } from './workspace-admin'

// A lab's setup as a file: record types, sheet layouts, workflows, templates
// and pipelines, named by key. The shape is written down in
// docs/api/setup-file-api.md.

export const SETUP_FORMAT = 'sheetbase-setup'

export const SETUP_FORMAT_VERSION = 1

export const SETUP_SECTIONS = [
  'termLists',
  'sheetLayouts',
  'recordTypes',
  'workflows',
  'templates',
  'pipelines',
] as const

export type SetupSection = (typeof SETUP_SECTIONS)[number]

export const SETUP_ACTIONS = [
  'create',
  'same',
  'conflict',
  'pending',
  'blocked',
] as const

export type SetupAction = (typeof SETUP_ACTIONS)[number]

export const SETUP_CHOICES = ['create', 'add', 'update', 'skip'] as const

export type SetupChoice = (typeof SETUP_CHOICES)[number]

const changeSchema = z.object({
  path: z.string(),
  mine: z.unknown().nullish(),
  theirs: z.unknown().nullish(),
  effect: z.enum(['add', 'update', 'keep', 'replace', 'newVersion']),
})

export type SetupChange = z.infer<typeof changeSchema>

const planItemSchema = z.object({
  section: z.enum(SETUP_SECTIONS),
  key: z.string(),
  label: z.string(),
  action: z.enum(SETUP_ACTIONS),
  changes: z.array(changeSchema).default([]),
  choices: z.array(z.enum(SETUP_CHOICES)).default(['skip']),
  note: z.string().nullish(),
  code: z
    .array(
      z.object({
        step: z.string(),
        language: z.string(),
        source: z.string(),
      }),
    )
    .nullish(),
})

export type SetupPlanItem = z.infer<typeof planItemSchema>

export const labSetupPreviewSchema = z.object({
  ok: z.boolean(),
  problem: z.string().nullish(),
  items: z.array(planItemSchema),
  counts: z.object({
    create: z.number(),
    same: z.number(),
    conflict: z.number(),
    pending: z.number().default(0),
    blocked: z.number(),
  }),
})

export type SetupPreview = z.infer<typeof labSetupPreviewSchema>

const resultItemSchema = z.object({
  section: z.enum(SETUP_SECTIONS),
  key: z.string(),
  label: z.string(),
  status: z.enum([
    'created',
    'updated',
    'same',
    'skipped',
    'pending',
    'blocked',
    'failed',
  ]),
  message: z.string().nullish(),
})

export type SetupResultItem = z.infer<typeof resultItemSchema>

export const labSetupResultSchema = z.object({
  counts: z.object({
    created: z.number(),
    updated: z.number(),
    same: z.number(),
    skipped: z.number(),
    pending: z.number(),
    blocked: z.number(),
    failed: z.number(),
  }),
  items: z.array(resultItemSchema),
})

export type SetupResult = z.infer<typeof labSetupResultSchema>

export type SetupDecisions = Record<string, SetupChoice>

export const decisionKey = (item: { section: string; key: string }) =>
  `${item.section}/${item.key}`

const setupDocumentSchema = z.looseObject({
  format: z.literal(SETUP_FORMAT),
  formatVersion: z.number(),
  contents: z.record(z.string(), z.unknown()),
})

export type SetupDocument = z.infer<typeof setupDocumentSchema>

export type ParsedSetup =
  { ok: true; setup: JsonObject } | { ok: false; message: string }

export function parseSetupText(text: string): ParsedSetup {
  let value: unknown

  try {
    value = JSON.parse(text)
  } catch {
    return { ok: false, message: 'This file is not valid JSON.' }
  }

  const parsed = setupDocumentSchema.safeParse(value)

  if (!parsed.success) {
    return {
      ok: false,
      message: 'This is not a Sheetbase setup file.',
    }
  }

  // SAFETY: the file parsed as JSON, so every member is a JSON value.
  return { ok: true, setup: parsed.data as JsonObject }
}

export function planCounts(preview: SetupPreview) {
  return preview.counts
}

export function describeSetupPlan(preview: SetupPreview) {
  return preview.items.map((item) => ({
    section: item.section,
    key: item.key,
    action: item.action,
    choices: item.choices,
    note: item.note ?? undefined,
    changes: item.changes
      .filter((change) => change.effect !== 'keep')
      .map((change) => `${change.effect} ${change.path}`),
  }))
}

export async function exportLabSetup(
  client: DataClient,
  sections?: readonly SetupSection[],
): Promise<JsonObject> {
  return client.rpc<JsonObject>('export_lab_setup', {
    p_sections: sections && sections.length > 0 ? [...sections] : null,
  })
}

export async function previewLabSetup(
  client: DataClient,
  setup: JsonObject,
): Promise<SetupPreview> {
  return labSetupPreviewSchema.parse(
    await client.rpc('preview_lab_setup_import', { p_setup: setup }),
  )
}

export async function applyLabSetup(
  client: DataClient,
  setup: JsonObject,
  decisions: SetupDecisions,
): Promise<SetupResult> {
  return labSetupResultSchema.parse(
    await client.rpc('apply_lab_setup_import', {
      p_setup: setup,
      p_decisions: decisions,
    }),
  )
}

export const submitDraftsSchema = z.object({
  submitted: z.number(),
  items: z.array(
    z.object({
      key: z.string(),
      status: z.string(),
      message: z.string().optional(),
    }),
  ),
})

export type SubmitDraftsResult = z.infer<typeof submitDraftsSchema>

export async function submitSetupDrafts(
  client: DataClient,
): Promise<SubmitDraftsResult> {
  return submitDraftsSchema.parse(
    await client.rpc('submit_lab_setup_drafts', { p_reason: null }),
  )
}

export function submitNote(result: SubmitDraftsResult): string {
  const waiting = result.items.filter((i) => i.status === 'already waiting')
  const failed = result.items.filter((i) => i.status === 'failed')
  const parts = [`${result.submitted} sent for approval`]

  if (waiting.length > 0) parts.push(`${waiting.length} already waiting`)

  if (failed.length > 0) parts.push(`${failed.length} could not be sent`)

  return `${parts.join(', ')}.`
}

/** Record types an import saved as drafts, waiting for approval. */
export function draftKeys(result: SetupResult): string[] {
  return result.items
    .filter(
      (item) =>
        item.section === 'recordTypes' &&
        (item.message ?? '').includes('saved as a draft version'),
    )
    .map((item) => item.key)
}

export function resultNote(result: SetupResult): string {
  const { counts } = result
  const parts = [`${counts.created} added`]

  if (counts.updated > 0) parts.push(`${counts.updated} changed`)

  if (counts.pending > 0) {
    parts.push(`${counts.pending} waiting to be published`)
  }

  if (counts.failed > 0) parts.push(`${counts.failed} could not be imported`)

  return `Setup imported: ${parts.join(', ')}.`
}

export function setupFileName(labName: string | undefined, now = new Date()) {
  const slug = (labName ?? 'lab')
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '')

  return `${slug || 'lab'}-setup-${now.toISOString().slice(0, 10)}.json`
}

export function itemCount(setup: JsonObject): number {
  // SAFETY: parseSetupText has already checked contents is an object of lists.
  const contents = (setup as { contents?: Record<string, unknown[]> }).contents

  return Object.values(contents ?? {}).reduce<number>(
    (sum, items) => sum + (Array.isArray(items) ? items.length : 0),
    0,
  )
}

export type PreviewFailure = 'not-allowed' | 'busy' | 'failed'

/** Which reason applies when the preview could not be loaded. */
export function previewFailure(error: Error): PreviewFailure {
  if (!(error instanceof DataClientError)) return 'failed'

  if (error.code === 'permission_denied' || error.status === 403) {
    return 'not-allowed'
  }

  if (error.code === 'rate_limited' || error.status === 429) return 'busy'

  return 'failed'
}
