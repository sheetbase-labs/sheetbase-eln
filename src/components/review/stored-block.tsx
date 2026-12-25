import { z } from 'zod'

import { BlockPreview } from '#/components/notebook/block-preview'
import { blockTypeLabel } from '#/components/notebook/block-labels'
import { Card } from '#/components/ui/card'
import { DescriptionList } from '#/components/ui/layout'
import type { NotebookBlock } from '#/lib/notebook-data'
import type {
  CanonicalRevisionEntity,
  CanonicalRevisionEnvelope,
} from '#/lib/revision-diff'
import { t } from '#/copy'

export const LIVE_PREVIEW_BLOCK_TYPES = new Set([
  'sheet',
  'file',
  'protocol_reference',
  'pipeline_output',
  'analysis',
  'plate_run',
])

export function isEntity(value: unknown): value is CanonicalRevisionEntity {
  return (
    value instanceof Object &&
    !(value instanceof Function) &&
    !(value instanceof Array)
  )
}

export function text(value: CanonicalRevisionEntity[string]): string | null {
  const parsed = z.string().safeParse(value)

  return parsed.success && parsed.data.trim().length > 0
    ? parsed.data.trim()
    : null
}

const frozenScalar = z.union([
  z.number(),
  z.nan(),
  z.literal(Infinity),
  z.literal(-Infinity),
  z.boolean(),
])

export function fieldValue(
  value: CanonicalRevisionEntity[string],
): string | null {
  const asText = text(value)

  if (asText) return asText

  const parsed = frozenScalar.safeParse(value)

  if (parsed.success) return String(parsed.data)

  return null
}

function sentenceCase(value: string | null): string | null {
  return value ? `${value.charAt(0).toUpperCase()}${value.slice(1)}` : null
}

const nativeNumber = z.union([
  z.number(),
  z.nan(),
  z.literal(Infinity),
  z.literal(-Infinity),
])

function nativeNumberValue<Value>(read: () => Value) {
  return nativeNumber.safeParse(read()).success
    ? nativeNumber.parse(read())
    : undefined
}

function nativeStringValue<Value>(read: () => Value) {
  return z.string().safeParse(read()).success
    ? z.string().parse(read())
    : undefined
}

export function toPreviewBlock(
  block: CanonicalRevisionEntity,
  recordId: string,
): NotebookBlock {
  const payload = isEntity(block.payload) ? block.payload : {}

  return {
    id: String(block.id),
    recordId,

    type: nativeStringValue(() => block.type) ?? 'unknown',
    payload,
    payloadSchemaVersion:
      nativeNumberValue(() => block.payloadSchemaVersion) ?? 0,

    order: nativeNumberValue(() => block.order) ?? 0,

    version: nativeNumberValue(() => block.version) ?? 0,
  }
}

export function FrozenFacts({
  block,
  note = true,
}: {
  block: CanonicalRevisionEntity
  /** Says where the live version is; off where the block may be gone. */
  note?: boolean
}) {
  const payload: CanonicalRevisionEnvelope['record'] = isEntity(block.payload)
    ? block.payload
    : {}

  const type =
    blockTypeLabel(text(block.type) ?? '') || t('projects.documentReview.block')

  const facts = [
    [
      t('projects.documentReview.facts.name'),
      fieldValue(payload.displayName) ?? fieldValue(payload.label),
    ],
    [
      t('projects.documentReview.facts.mediaType'),
      fieldValue(payload.mediaType),
    ],
    [t('projects.documentReview.facts.size'), fieldValue(payload.byteSize)],
    [
      t('projects.documentReview.facts.protocol'),
      fieldValue(payload.protocolTitle),
    ],
    [
      t('projects.documentReview.facts.protocolId'),
      fieldValue(payload.protocolIdentifier),
    ],
    [
      t('projects.documentReview.facts.approval'),
      sentenceCase(fieldValue(payload.approvalStatus)),
    ],
    [t('projects.documentReview.facts.analysis'), fieldValue(payload.title)],
    [t('projects.documentReview.facts.run'), fieldValue(payload.runId)],
    [
      t('projects.documentReview.facts.datasetVersion'),
      fieldValue(payload.datasetVersionId),
    ],
  ].filter((entry): entry is [string, string] => entry[1] !== null)

  return (
    <Card padding="none" tone="muted" className="border-dashed px-3 py-2.5">
      <p className="text-caption font-semibold text-fg">
        {note
          ? t('projects.documentReview.frozenAtSubmission', { type })
          : type}
      </p>
      {facts.length > 0 ? (
        <DescriptionList
          className="mt-1.5 gap-y-0.5 text-caption"
          items={facts}
        />
      ) : null}
      {note ? (
        <p className="mt-1.5 text-caption text-fg-muted">
          {t('projects.documentReview.frozenNote')}
        </p>
      ) : null}
    </Card>
  )
}

/** A whole block as it was stored, read the way the notebook shows it. */
export function StoredBlock({ block }: { block: CanonicalRevisionEntity }) {
  return LIVE_PREVIEW_BLOCK_TYPES.has(text(block.type) ?? '') ? (
    <FrozenFacts block={block} note={false} />
  ) : (
    <BlockPreview block={toPreviewBlock(block, '')} frozen />
  )
}
