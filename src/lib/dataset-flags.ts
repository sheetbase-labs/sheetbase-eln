import { z } from 'zod'

import type { DataClient } from './data-client'
import { notebookDataClient } from './notebook-data'
import { CHART_ROW_ID_KEY } from './visualisation-pipeline'

export type DatasetValueFlagKind =
  'out_of_range' | 'missing_unit' | 'above_curve' | 'high_cv'

export type DatasetValueFlagSource = 'manual' | 'system'

export type DatasetSystemRule = 'out_of_range' | 'missing_unit' | 'high_cv'

export interface DatasetSystemFlagProvenance {
  rule: DatasetSystemRule
  evaluatedValue: unknown
  threshold: unknown
  evaluatedAt: string | null
}

export interface DatasetValueFlagWire {
  id: string
  dataset_id: string
  row_id: string
  field_id: string
  kind: DatasetValueFlagKind
  source: DatasetValueFlagSource
  system_rule: DatasetSystemRule | null
  reason: string
  comment: string | null
  evaluated_value: unknown
  threshold: unknown
  evaluated_at: string | null
  set_at: string
  cleared_at: string | null
  cleared_reason: string | null
}

export interface DatasetValueFlag {
  id: string
  datasetId: string
  rowId: string
  fieldId: string
  kind: DatasetValueFlagKind

  source?: DatasetValueFlagSource

  systemRule?: DatasetSystemRule | null
  reason: string
  comment: string | null
  evaluatedValue?: unknown
  threshold?: unknown
  evaluatedAt?: string | null
  setAt: string

  clearedReason?: string | null
}

export function toDatasetValueFlag(
  wire: DatasetValueFlagWire,
): DatasetValueFlag {
  return {
    id: wire.id,
    datasetId: wire.dataset_id,
    rowId: wire.row_id,
    fieldId: wire.field_id,
    kind: wire.kind,
    source: wire.source,
    systemRule: wire.system_rule ?? null,
    reason: wire.reason,
    comment: wire.comment,
    evaluatedValue: wire.evaluated_value,
    threshold: wire.threshold,
    evaluatedAt: wire.evaluated_at,
    setAt: wire.set_at,
    clearedReason: wire.cleared_reason ?? null,
  }
}

export function systemFlagProvenance(
  flag: DatasetValueFlag,
): DatasetSystemFlagProvenance | null {
  if (flag.source !== 'system' || !flag.systemRule) return null

  return {
    rule: flag.systemRule,
    evaluatedValue: flag.evaluatedValue,
    threshold: flag.threshold,
    evaluatedAt: flag.evaluatedAt ?? flag.setAt,
  }
}

export const datasetFlagsQueryKeys = {
  active: (datasetId: string) =>
    ['dataset-value-flags', 'active', datasetId] as const,
}

export async function fetchActiveDatasetFlags(
  client: DataClient = notebookDataClient,
  datasetId: string,
): Promise<DatasetValueFlag[]> {
  const rows = await client.list<DatasetValueFlagWire>(
    'dataset_value_flags',
    `?dataset_id=eq.${encodeURIComponent(datasetId)}&cleared_at=is.null&select=id,dataset_id,row_id,field_id,kind,source,system_rule,reason,comment,evaluated_value,threshold,evaluated_at,set_at,cleared_at,cleared_reason`,
  )

  return rows.map((row) => toDatasetValueFlag(row))
}

export interface FlagDatasetValueInput {
  datasetId: string
  rowId: string
  fieldId: string

  kind?: DatasetValueFlagKind
  reason: string
  comment?: string | null
}

export async function flagDatasetValue(
  client: DataClient = notebookDataClient,
  input: FlagDatasetValueInput,
): Promise<DatasetValueFlag> {
  const wire = await client.rpc<DatasetValueFlagWire>('flag_dataset_value', {
    p_dataset_id: input.datasetId,
    p_row_id: input.rowId,
    p_field_id: input.fieldId,
    p_kind: input.kind ?? 'out_of_range',
    p_reason: input.reason,
    p_comment: input.comment ?? null,
  })

  return toDatasetValueFlag(wire)
}

export async function clearDatasetValueFlag(
  client: DataClient = notebookDataClient,
  flagId: string,
  reason?: string | null,
): Promise<DatasetValueFlag> {
  const wire = await client.rpc<DatasetValueFlagWire>(
    'clear_dataset_value_flag',
    { p_flag_id: flagId, p_reason: reason ?? null },
  )

  return toDatasetValueFlag(wire)
}

export function flagKey(rowId: string, fieldId: string): string {
  return `${rowId}:${fieldId}`
}

export function buildFlagIndex(
  flags: readonly DatasetValueFlag[],
): Map<string, DatasetValueFlag> {
  const index = new Map<string, DatasetValueFlag>()

  for (const flag of flags) index.set(flagKey(flag.rowId, flag.fieldId), flag)

  return index
}

export function isValueFlagged(
  index: ReadonlyMap<string, DatasetValueFlag>,
  rowId: string,
  fieldId: string,
): boolean {
  return index.has(flagKey(rowId, fieldId))
}

export function filterRowsByFlags<Row extends Record<string, unknown>>(
  rows: readonly Row[],
  flags: readonly DatasetValueFlag[],
  fieldIds: readonly string[],
): Row[] {
  if (flags.length === 0 || fieldIds.length === 0) return [...rows]
  const index = buildFlagIndex(flags)

  return rows.filter((row) => {
    const rowId = z.string().safeParse(row[CHART_ROW_ID_KEY])

    if (!rowId.success) return true

    return !fieldIds.some((fieldId) =>
      isValueFlagged(index, rowId.data, fieldId),
    )
  })
}

export interface ExcludedValue {
  rowId: string
  fieldId: string
  flag: DatasetValueFlag
}

export interface ExcludedRows<Row> {
  rows: Row[]
  excluded: ExcludedValue[]
}

export interface ExclusionSummary {
  valueCount: number

  rowCount: number

  kinds: DatasetValueFlagKind[]
}

export function summariseExcludedValues(
  excluded: readonly ExcludedValue[],
): ExclusionSummary {
  const values = new Set<string>()
  const rows = new Set<string>()
  const kinds = new Set<DatasetValueFlagKind>()

  for (const item of excluded) {
    values.add(flagKey(item.rowId, item.fieldId))
    rows.add(item.rowId)
    kinds.add(item.flag.kind)
  }

  return {
    valueCount: values.size,
    rowCount: rows.size,
    kinds: Array.from(kinds).sort(),
  }
}

export function excludeFlaggedValues<T>(
  rows: readonly T[],
  index: ReadonlyMap<string, DatasetValueFlag>,
  rowIdOf: (row: T) => string,
  fieldId: string,
): ExcludedRows<T> {
  const kept: T[] = []
  const excluded: ExcludedValue[] = []

  for (const row of rows) {
    const rowId = rowIdOf(row)
    const flag = index.get(flagKey(rowId, fieldId))

    if (flag) excluded.push({ rowId, fieldId, flag })
    else kept.push(row)
  }

  return { rows: kept, excluded }
}

export interface RequestRepeatInput {
  sourceRecordId: string

  datasetId: string
  scheduledAt?: string | null

  plannedRowCount?: number

  sourceRowId?: string | null
  sourceFieldId?: string | null
  title?: string | null

  properties?: Record<string, z.core.util.JSONType>
}

export interface RequestRepeatResult {
  sample: { id: string; identifier: string }
  datasetId: string
  plannedRowIds: string[]
  plannedRows: { id: string; plannedKey: string }[]
  idempotent: boolean
}

export async function requestRepeat(
  client: DataClient = notebookDataClient,
  input: RequestRepeatInput,
): Promise<RequestRepeatResult> {
  return client.rpc<RequestRepeatResult>('request_repeat', {
    p_source_record_id: input.sourceRecordId,
    p_dataset_id: input.datasetId,
    p_scheduled_at: input.scheduledAt ?? null,
    p_planned_row_count: input.plannedRowCount ?? 1,
    p_source_row_id: input.sourceRowId ?? null,
    p_source_field_id: input.sourceFieldId ?? null,
    p_title: input.title ?? null,
    p_properties: input.properties ?? {},
  })
}
