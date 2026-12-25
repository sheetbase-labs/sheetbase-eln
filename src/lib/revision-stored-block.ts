import { z } from 'zod'

import type { NotebookBlock } from '#/lib/notebook-data'
import type { CanonicalRevisionEntity } from '#/lib/revision-diff'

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
