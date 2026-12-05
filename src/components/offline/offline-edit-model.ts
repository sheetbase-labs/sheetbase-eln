import { z } from 'zod'

import { t } from '#/copy'
import { formatTime } from '#/lib/format-date'
import { isRichTextPayload, richTextToPlainText } from '#/lib/blocks'
import { richTextPayloadFromText } from '#/lib/offline/replay'
import type { LiveStatus } from '#/lib/live-events'
import type { NotebookBlock } from '#/lib/notebook-data'
import type { OfflineEdit, OfflineJsonValue } from '#/lib/offline/store'

export function blockEditTargetKey(blockId: string): string {
  return `block:${blockId}`
}

export function cellEditTargetKey(
  sheetInstanceId: string,
  rowId: string,
  columnId: string,
): string {
  return `cell:${sheetInstanceId}:${rowId}:${columnId}`
}

export function rowEditTargetKey(sheetInstanceId: string): string {
  return `row:${sheetInstanceId}`
}

export function commentEditTargetKey(sheetInstanceId: string): string {
  return `comment:${sheetInstanceId}`
}

export function offlineEditTargetKey(edit: OfflineEdit): string {
  switch (edit.kind) {
    case 'block_text':
    case 'block_payload':
      return blockEditTargetKey(edit.blockId)
    case 'cell':
      return cellEditTargetKey(edit.sheetInstanceId, edit.rowId, edit.columnId)
    case 'row':
      return rowEditTargetKey(edit.sheetInstanceId)
    case 'comment':
      return commentEditTargetKey(edit.sheetInstanceId)
  }
}

export function formatClockTime(iso: string): string {
  const date = new Date(iso)

  if (Number.isNaN(date.getTime())) return iso

  return formatTime(date)
}

function shortText(value: string, limit = 60): string {
  const collapsed = value.replace(/\s+/g, ' ').trim()

  return collapsed.length > limit
    ? `${collapsed.slice(0, limit - 1)}…`
    : collapsed
}

function previewValue(value: OfflineJsonValue | undefined): string {
  if (value === null || value === undefined) return 'empty'

  const text = z.string().safeParse(value)

  if (text.success) return shortText(text.data, 40)

  const number = z.number().safeParse(value)

  if (number.success) return String(number.data)

  const flag = z.boolean().safeParse(value)

  if (flag.success) return String(flag.data)

  return shortText(JSON.stringify(value), 40)
}

function blockTypeLabel(type: string): string {
  return type.replace(/_/g, ' ')
}

const payloadRecordSchema = z.record(z.string(), z.json())
const payloadArraySchema = z.array(z.json())

export function blockPayloadSummary(payload: NotebookBlock['payload']): string {
  if (isRichTextPayload(payload)) return richTextToPlainText(payload)

  const found: string[] = []

  const walk = (value: z.core.util.JSONType, depth: number) => {
    if (found.length >= 4 || depth > 4) return

    const text = z.string().safeParse(value)

    if (text.success) {
      if (text.data.trim() && !/^[0-9a-f-]{20,}$/i.test(text.data))
        found.push(text.data)

      return
    }

    const items = payloadArraySchema.safeParse(value)

    if (items.success) {
      for (const item of items.data) walk(item, depth + 1)

      return
    }

    const record = payloadRecordSchema.safeParse(value)

    if (!record.success) return

    for (const [key, item] of Object.entries(record.data)) {
      if (/^(id|type|kind|key)$|Id$|_id$/.test(key)) continue
      walk(item, depth + 1)
    }
  }

  const record = payloadRecordSchema.safeParse(payload)

  if (!record.success) return ''

  for (const [, item] of Object.entries(record.data)) walk(item, 1)

  return found.join(' · ')
}

export interface OfflineEditDescription {
  at: string
  title: string
  detail: string
}

export function describeOfflineEdit(edit: OfflineEdit): OfflineEditDescription {
  switch (edit.kind) {
    case 'block_text':
      return {
        at: edit.createdAt,
        title: t('notebook.offlineEdits.title'),
        detail: shortText(edit.text) || t('notebook.offlineEdits.detail'),
      }
    case 'block_payload':
      return {
        at: edit.createdAt,
        title: t('notebook.offlineEdits.editedBlockTitle', {
          blockType: blockTypeLabel(edit.blockType),
        }),
        detail:
          shortText(blockPayloadSummary(edit.payload)) ||
          t('notebook.offlineEdits.detail'),
      }
    case 'cell':
      return {
        at: edit.createdAt,
        title: t('notebook.offlineEdits.editedASheetCellTitle'),
        detail: t('notebook.offlineEdits.detail2', {
          columnId: edit.columnId,
          rowId: edit.rowId,
          previewValue: previewValue(edit.value),
        }),
      }
    case 'row':
      return {
        at: edit.createdAt,
        title: t('notebook.offlineEdits.addedASheetRowTitle'),
        detail: t('notebook.offlineEdits.values', {
          count: Object.keys(edit.values).length,
        }),
      }
    case 'comment':
      return {
        at: edit.createdAt,
        title: t('notebook.offlineEdits.addedACommentTitle'),
        detail: shortText(edit.body) || t('notebook.offlineEdits.detail3'),
      }
  }
}

export const OFFLINE_EDITABLE_BLOCK_TYPES: ReadonlySet<string> = new Set([
  'rich_text',
  'checklist',
  'callout',
  'conclusion',
  'metric',
  'procedure_step',
  'materials',
  'plate_map',
  'corrective_actions',
  'structure',
  'reaction',
])

export function canEditBlockOffline(type: string): boolean {
  return OFFLINE_EDITABLE_BLOCK_TYPES.has(type)
}

export function losslessPlainText(
  payload: NotebookBlock['payload'],
): string | null {
  if (!isRichTextPayload(payload)) return null
  const text = richTextToPlainText(payload)
  const rebuilt = richTextPayloadFromText(text)

  return JSON.stringify(rebuilt) === JSON.stringify(payload) ? text : null
}

export function overlayQueuedBlocks<
  T extends Pick<NotebookBlock, 'id' | 'payload'>,
>(blocks: T[], edits: readonly OfflineEdit[]): T[] {
  const queued = new Map<
    string,
    | Extract<OfflineEdit, { kind: 'block_payload' }>['payload']
    | ReturnType<typeof richTextPayloadFromText>
  >()

  for (const edit of edits) {
    if (edit.kind === 'block_payload') queued.set(edit.blockId, edit.payload)
    else if (edit.kind === 'block_text') {
      queued.set(edit.blockId, richTextPayloadFromText(edit.text))
    }
  }

  if (queued.size === 0) return blocks

  return blocks.map((block) => {
    const payload = queued.get(block.id)

    return payload ? { ...block, payload } : block
  })
}

export function isConnectionDown(status: LiveStatus['status']): boolean {
  return status === 'reconnecting' || status === 'offline'
}
