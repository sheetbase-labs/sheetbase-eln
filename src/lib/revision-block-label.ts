import { t } from '#/copy'
import { z } from 'zod'

import type { CanonicalRevisionEntity } from './revision-diff'

const BLOCK_TYPE_LABELS = new Map<string, string>([
  ['rich_text', t('projects.revisionDocument.text')],
  ['heading', t('projects.revisionDocument.heading')],
  ['note', t('projects.revisionDocument.note')],
  ['callout', t('projects.revisionDocument.callout')],
  ['checklist', t('projects.revisionDocument.checklist')],
  ['metric', t('projects.revisionDocument.metric')],
  ['table', t('projects.revisionDocument.table')],
  ['sheet', t('projects.revisionDocument.sheet')],
  ['chart', t('projects.revisionDocument.chart')],
  ['analysis', t('projects.revisionDocument.analysis')],
  ['pipeline_output', t('projects.revisionDocument.pipelineOutput')],
  ['plate_map', t('projects.revisionDocument.plateMap')],
  ['plate_run', t('features.plateRuns.block.label')],
  ['structure', t('projects.revisionDocument.structure')],
  ['reaction', t('projects.revisionDocument.reaction')],
  ['code_cell', t('projects.revisionDocument.codeCell')],
  ['sequence', t('projects.revisionDocument.sequence')],
  ['file', t('projects.revisionDocument.file')],
  ['linked_record', t('projects.revisionDocument.linkedRecord')],
  ['protocol_reference', t('projects.revisionDocument.protocolReference')],
  ['materials', t('projects.revisionDocument.materials')],
  ['procedure_step', t('projects.revisionDocument.procedureStep')],
])

const canonicalEntity = z
  .record(z.string(), z.unknown())
  .refine((value) => !Array.isArray(value))

const nonEmptyText = z
  .string()
  .transform((value) => value.trim())
  .refine((value) => value.length > 0)

function isEntity(value: unknown): value is CanonicalRevisionEntity {
  return canonicalEntity.safeParse(value).success
}

function asString<Value>(value: Value): string | null {
  const parsed = nonEmptyText.safeParse(value)

  return parsed.success ? parsed.data : null
}

/** What a reader calls a block: its own title, or its kind. */
export function blockLabel(block: Partial<CanonicalRevisionEntity>): string {
  const payload = isEntity(block.payload) ? block.payload : null

  const own =
    asString(payload?.title) ??
    asString(payload?.text) ??
    asString(payload?.label) ??
    asString(payload?.displayName) ??
    asString(payload?.protocolTitle)

  if (own) return own.length > 80 ? `${own.slice(0, 79)}…` : own
  const type = asString(block.type) ?? 'block'

  return (
    BLOCK_TYPE_LABELS.get(type) ??
    t('projects.revisionDocument.blockId', { id: String(block.id) })
  )
}
