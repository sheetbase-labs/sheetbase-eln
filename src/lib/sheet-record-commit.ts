import { z } from 'zod'
import { toJson } from '#/lib/json'

import type { DataClient } from './data-client'
import { createDataClient } from './data-client'
import type { ComposedSheetSnapshot } from './sheet-composition-data'
import type { SheetWriteTarget } from './sheet-write-back'
import { resolveSheetWriteTarget } from './sheet-write-back'
import {
  pipelineJsonObjectSchema,
  pipelineJsonValueSchema,
} from './pipelines/types'

type WithoutColumnId<T> = T extends unknown ? Omit<T, 'columnId'> : never

export type SheetRecordWriteTarget = WithoutColumnId<SheetWriteTarget> & {
  rowKey?: string
  identityValues?: unknown[]
  compositionOffset?: number
  instanceId?: string
  expectedRevision?: number
}

const RECORD_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function enrichSheetRecordWriteTarget(
  composition: ComposedSheetSnapshot,
  rowKey: string,
  resolved: SheetWriteTarget,
): SheetRecordWriteTarget {
  if (resolved.kind !== 'local') return resolved
  const row = composition.rows.find((item) => item.rowKey === rowKey)

  return {
    ...resolved,
    instanceId: composition.instanceId,
    expectedRevision: composition.revision,
    rowKey,
    identityValues: row?.identityValues,
    compositionOffset: row?.compositionOffset ?? composition.offset,
  }
}

export function composedSheetRecordLinkBatchRows<CellValue>(
  composition: ComposedSheetSnapshot,
  pendingValues: Record<string, Record<string, CellValue>> = {},
): Array<{
  rowKey: string
  operation: 'link'
  recordId: string
  writeTarget: SheetRecordWriteTarget
}> {
  const columns = composition.boundProjection?.columns ?? []

  const picker = columns.find(
    (column) =>
      column.presentation.kind === 'record-picker' &&
      column.permission.editability === 'editable',
  )

  if (!picker) return []

  return (composition.boundProjection?.rows ?? []).flatMap((row) => {
    const pending = Object.hasOwn(pendingValues, row.rowKey)
      ? pendingValues[row.rowKey][picker.id]
      : undefined

    const projected = row.values[picker.id]

    const raw =
      pending ?? (projected.kind === 'present' ? projected.value : null)

    const decoded = z.string().safeParse(raw)

    if (!decoded.success || !RECORD_UUID.test(decoded.data)) return []

    try {
      const resolved = resolveSheetWriteTarget({
        composition,
        rowKey: row.rowKey,
        columnId: picker.id,
      })

      return [
        {
          rowKey: row.rowKey,
          operation: 'link' as const,
          recordId: decoded.data,
          writeTarget: enrichSheetRecordWriteTarget(
            composition,
            row.rowKey,
            resolved,
          ),
        },
      ]
    } catch {
      return []
    }
  })
}

export function createAndLinkSheetRecord(
  input: {
    projectId: string
    modelKey: string
    title: string

    customFields?: Record<string, string | number | boolean | null>
    writeTarget: SheetRecordWriteTarget
  },
  client: DataClient = createDataClient(),
) {
  return client.rpc('create_and_link_sheet_record', {
    p_project_id: input.projectId,
    p_model_key: input.modelKey,
    p_title: input.title,
    p_custom_fields: input.customFields ?? {},
    p_write_target: pipelineJsonObjectSchema.parse(toJson(input.writeTarget)),
  })
}

export function commitSheetRecordBatch(
  input: {
    projectId: string
    modelKey: string
    rows: unknown[]
    idempotencyKey: string
  },
  client: DataClient = createDataClient(),
) {
  return client.rpc('commit_sheet_record_batch', {
    p_project_id: input.projectId,
    p_model_key: input.modelKey,
    p_rows: pipelineJsonValueSchema.parse(toJson(input.rows)),
    p_idempotency_key: input.idempotencyKey,
  })
}
