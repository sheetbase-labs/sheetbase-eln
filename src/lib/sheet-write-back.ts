import { z } from 'zod'

import type { DataClient } from './data-client'
import { createDataClient } from './data-client'
import type { ComposedSheetSnapshot } from './sheet-composition-data'
import { mutateSheetLocalState } from './sheet-local-data'
import { pipelineJsonObjectSchema } from './pipelines/types'

const uuid = z.string().uuid()

export class SheetBatchValidationError extends Error {
  readonly errors: Array<{ code: string; rowId?: string; fieldId?: string }>

  constructor(
    errors:
      Array<{ code: string; rowId?: string; fieldId?: string }> | undefined,
  ) {
    const first = errors?.[0]
    super(
      first
        ? `sheet_batch_validation_failed: ${first.code}`
        : 'sheet_batch_validation_failed',
    )
    this.name = 'SheetBatchValidationError'
    this.errors = errors ?? []
  }
}

export class SheetMixedAuthorityWriteError extends Error {
  constructor() {
    super(
      'mixed_authority_write: Range operation rejected: it spans more than one authoritative target; nothing was written. Split the edit so each range operation writes to one dataset/record/local surface.',
    )
    this.name = 'SheetMixedAuthorityWriteError'
  }
}

export type SheetWriteTarget =
  | {
      kind: 'dataset'
      columnId: string
      datasetId: string
      rowId: string
      fieldId: string
      expectedDatasetRevision: number
      expectedRowRevision: number
    }
  | {
      kind: 'model'
      columnId: string
      recordId: string
      fieldId: string
      fieldName: string
      expectedMetadataVersion: number
    }
  | { kind: 'local'; columnId: string; fieldId: string }

export type SheetCellWriteError =
  | 'ambiguous_target'
  | 'unresolved_target'
  | 'calculated_read_only'
  | 'permission_denied'
  | 'invalid_value'
  | 'mixed_authority_write'
  | 'stale'
  | 'conflict'

export function resolveSheetWriteTarget(input: {
  composition: ComposedSheetSnapshot
  rowKey: string
  columnId: string
}): SheetWriteTarget {
  const sourceRows = input.composition.rows.filter(
    ({ rowKey }) => rowKey === input.rowKey,
  )

  if (sourceRows.length > 1) throw new Error('ambiguous_target')

  if (sourceRows.length !== 1) throw new Error('unresolved_target')

  if (input.composition.localFieldIds.includes(input.columnId))
    return { kind: 'local', columnId: input.columnId, fieldId: input.columnId }
  const configuration = input.composition.definitionConfiguration

  if (!configuration || !input.composition.boundProjection)
    throw new Error('unresolved_target')
  const column = configuration.columns.find(({ id }) => id === input.columnId)

  if (!column) throw new Error('unresolved_target')

  if (column.source.kind === 'calculated')
    throw new Error('calculated_read_only')

  if (column.source.kind === 'declared') throw new Error('unresolved_target')
  const source = column.source

  const rules = configuration.writeBackRules.flatMap((rule) =>
    rule.bindingId === source.bindingId
      ? rule.mappings
          .filter(({ columnId }) => columnId === column.id)
          .map(({ targetFieldId }) => targetFieldId)
      : [],
  )

  if (rules.length > 1) throw new Error('ambiguous_target')

  if (rules.length !== 1 || rules[0] !== source.sourceFieldId)
    throw new Error('unresolved_target')

  const projectedRows = input.composition.boundProjection.rows.filter(
    ({ rowKey }) => rowKey === input.rowKey,
  )

  if (projectedRows.length > 1) throw new Error('ambiguous_target')

  if (!projectedRows[0] || !Object.hasOwn(projectedRows[0].values, column.id))
    throw new Error('unresolved_target')
  const value = projectedRows[0].values[column.id]

  if (value.kind === 'unmatched') throw new Error('unresolved_target')
  const provenance = value.provenance

  if (provenance.sourceKind === 'dataset') {
    if (provenance.sourceRowId === null || provenance.sourceRevision === null)
      throw new Error('unresolved_target')

    return {
      kind: 'dataset',
      columnId: column.id,
      datasetId: provenance.sourceDatasetId,
      rowId: provenance.sourceRowId,
      fieldId: provenance.sourceFieldId,
      expectedDatasetRevision: provenance.sourceDatasetRevision,
      expectedRowRevision: provenance.sourceRevision,
    }
  }

  return {
    kind: 'model',
    columnId: column.id,
    recordId: provenance.sourceRecordId,
    fieldId: provenance.sourceFieldId,
    fieldName: provenance.sourceFieldName,
    expectedMetadataVersion: provenance.sourceMetadataVersion,
  }
}

const thrownErrorSchema = z.looseObject({ code: z.coerce.string().optional() })

export function sheetCellWriteError<Cause>(error: Cause): SheetCellWriteError {
  const coded = thrownErrorSchema.safeParse(error)
  const code = coded.success ? (coded.data.code ?? '') : ''

  const message = error instanceof Error ? error.message : String(error)

  if (error instanceof SheetBatchValidationError) return 'invalid_value'

  if (error instanceof SheetMixedAuthorityWriteError)
    return 'mixed_authority_write'

  if (message.includes('ambiguous_target')) return 'ambiguous_target'

  if (message.includes('calculated_read_only')) return 'calculated_read_only'

  if (message.includes('unresolved_target')) return 'unresolved_target'

  if (code === '42501' || /42501|denied|permission/i.test(message))
    return 'permission_denied'

  if (
    ['SB001', 'SB073'].includes(code) ||
    /SB001|SB073|stale|revision|metadata version/i.test(message)
  )
    return 'stale'

  if (code === '23505' || /23505|conflict/i.test(message)) return 'conflict'

  return 'invalid_value'
}

async function dispatchResolvedSheetCell(
  input: {
    instanceId: string
    instanceRevision: number
    retryToken: string
    rowAddress:
      | { kind: 'local'; rowKey: string }
      | {
          kind: 'composed'
          rowKey: string
          identityValues: unknown[]
          compositionOffset: number
        }
    target: SheetWriteTarget
    value: unknown
  },
  client: DataClient,
) {
  uuid.parse(input.retryToken)

  if (input.target.kind === 'dataset')
    return client.rpc(
      'commit_dataset_row_batch',
      pipelineJsonObjectSchema.parse({
        p_dataset_id: input.target.datasetId,
        p_expected_dataset_revision: input.target.expectedDatasetRevision,
        p_rows: [
          {
            operation: 'update',
            rowId: input.target.rowId,
            expectedRevision: input.target.expectedRowRevision,
            values: { [input.target.fieldId]: input.value },
          },
        ],
        p_idempotency_key: input.retryToken,
      }),
    )

  if (input.target.kind === 'model')
    return client.rpc(
      'update_record_custom_fields',
      pipelineJsonObjectSchema.parse({
        p_record_id: input.target.recordId,
        p_expected_metadata_version: input.target.expectedMetadataVersion,
        p_values: { [input.target.fieldName]: input.value },
      }),
    )

  return mutateSheetLocalState(
    {
      instanceId: input.instanceId,
      expectedRevision: input.instanceRevision,
      retryToken: input.retryToken,
      rows: [input.rowAddress],
      cells: [
        {
          rowKey: input.rowAddress.rowKey,
          fieldId: input.target.fieldId,
          value: input.value,
        },
      ],
    },
    client,
  )
}

export function writeSheetCell(
  input: {
    composition: ComposedSheetSnapshot
    rowKey: string
    columnId: string
    retryToken: string
    value: unknown
  },
  client: DataClient = createDataClient(),
) {
  const target = resolveSheetWriteTarget(input)

  const row = input.composition.rows.find(
    ({ rowKey }) => rowKey === input.rowKey,
  )!

  return dispatchResolvedSheetCell(
    {
      instanceId: input.composition.instanceId,
      instanceRevision: input.composition.revision,
      retryToken: input.retryToken,
      rowAddress: {
        kind: 'composed',
        rowKey: row.rowKey,
        identityValues: row.identityValues,
        compositionOffset: input.composition.offset,
      },
      target,
      value: input.value,
    },
    client,
  )
}

export interface SheetCellWrite {
  rowKey: string
  columnId: string
  value: unknown
}

type DatasetCellWrite = {
  cell: SheetCellWrite
  target: Extract<SheetWriteTarget, { kind: 'dataset' }>
}

type RecordCellWrite = {
  cell: SheetCellWrite
  target: Extract<SheetWriteTarget, { kind: 'model' }>
}

export async function writeSheetCells(
  input: {
    composition: ComposedSheetSnapshot
    cells: SheetCellWrite[]
    retryToken: string
  },
  client: DataClient = createDataClient(),
): Promise<void> {
  const composition = input.composition

  const rowByKey = new Map(
    composition.rows.map((row) => [row.rowKey, row] as const),
  )

  const rowAddressFor = (rowKey: string) => {
    const row = rowByKey.get(rowKey)

    if (!row) throw new Error('unresolved_target')

    return {
      kind: 'composed' as const,
      rowKey: row.rowKey,
      identityValues: row.identityValues,
      compositionOffset: composition.offset,
    }
  }

  const resolved = input.cells.map((cell) => ({
    cell,
    target: resolveSheetWriteTarget({
      composition,
      rowKey: cell.rowKey,
      columnId: cell.columnId,
    }),
  }))

  const datasetGroups = new Map<string, DatasetCellWrite[]>()
  const recordGroups = new Map<string, RecordCellWrite[]>()

  const localCells: Array<{
    rowAddress: ReturnType<typeof rowAddressFor>
    cell: SheetCellWrite
  }> = []

  for (const entry of resolved) {
    const { cell, target } = entry

    if (target.kind === 'dataset') {
      const key = `${target.datasetId}:${target.expectedDatasetRevision}`
      const group = datasetGroups.get(key) ?? []
      group.push({ cell, target })
      datasetGroups.set(key, group)
    } else if (target.kind === 'model') {
      const group = recordGroups.get(target.recordId) ?? []
      group.push({ cell, target })
      recordGroups.set(target.recordId, group)
    } else {
      localCells.push({
        rowAddress: rowAddressFor(cell.rowKey),
        cell,
      })
    }
  }

  const commitGroupCount =
    datasetGroups.size + recordGroups.size + (localCells.length > 0 ? 1 : 0)

  if (commitGroupCount > 1) throw new SheetMixedAuthorityWriteError()

  const newUuid = () =>
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
          const r = (Math.random() * 16) | 0
          const v = c === 'x' ? r : (r & 0x3) | 0x8

          return v.toString(16)
        })

  await Promise.all(
    [...datasetGroups].map(async ([key, group]) => {
      const [dataset, expectedDatasetRevision] = key.split(':')

      const rowsByRowId = new Map<
        string,
        {
          rowId: string
          expectedRevision: number
          values: Record<string, SheetCellWrite['value']>
        }
      >()

      for (const { cell, target: t } of group) {
        let entry = rowsByRowId.get(t.rowId)

        if (!entry) {
          entry = {
            rowId: t.rowId,
            expectedRevision: t.expectedRowRevision,
            values: {},
          }
          rowsByRowId.set(t.rowId, entry)
        } else if (entry.expectedRevision !== t.expectedRowRevision) {
          throw new Error('ambiguous_target')
        }

        entry.values[t.fieldId] = cell.value
      }

      const rows = [...rowsByRowId.values()].map(
        ({ rowId, expectedRevision, values }) => ({
          operation: 'update' as const,
          rowId,
          expectedRevision,
          values,
        }),
      )

      const validated = await client.rpc<{
        ok?: boolean
        errors?: Array<{ code: string }>
      }>(
        'validate_dataset_row_batch',
        pipelineJsonObjectSchema.parse({
          p_dataset_id: dataset,
          p_expected_dataset_revision: Number(expectedDatasetRevision),
          p_rows: rows,
        }),
      )

      if (validated.ok === false) {
        throw new SheetBatchValidationError(validated.errors)
      }

      const committed = await client.rpc<{
        ok?: boolean
        errors?: Array<{ code: string }>
      }>(
        'commit_dataset_row_batch',
        pipelineJsonObjectSchema.parse({
          p_dataset_id: dataset,
          p_expected_dataset_revision: Number(expectedDatasetRevision),
          p_rows: rows,
          p_idempotency_key: `${input.retryToken}-${key.slice(0, 24)}`,
        }),
      )

      if (committed.ok === false) {
        throw new SheetBatchValidationError(committed.errors)
      }
    }),
  )

  await Promise.all(
    [...recordGroups].map(async ([recordId, group]) => {
      const values: Record<string, SheetCellWrite['value']> = {}

      for (const { cell, target } of group)
        values[target.fieldName] = cell.value

      const t = group[0].target

      await client.rpc(
        'update_record_custom_fields',
        pipelineJsonObjectSchema.parse({
          p_record_id: recordId,
          p_expected_metadata_version: t.expectedMetadataVersion,
          p_values: values,
        }),
      )
    }),
  )

  if (localCells.length > 0) {
    await mutateSheetLocalState(
      {
        instanceId: composition.instanceId,
        expectedRevision: composition.revision,
        retryToken: newUuid(),
        rows: localCells.map(({ rowAddress }) => rowAddress),
        cells: localCells.map(({ cell, rowAddress }) => ({
          rowKey: rowAddress.rowKey,
          fieldId: cell.columnId,
          value: cell.value,
        })),
      },
      client,
    )
  }
}
