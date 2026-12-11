import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'

import type { DataClient } from './data-client'
import { datasetValuePath, datasetVersionPath } from './navigation'
import { notebookDataClient } from './notebook-data'

const resultValueSchema = z.object({
  fieldId: z.string(),
  key: z.string(),
  label: z.string(),
  type: z.string(),
  unit: z.string().nullable(),

  linksHere: z.boolean(),
  value: z.unknown(),
})

const resultRowSchema = z.object({
  rowId: z.string(),
  datasetId: z.string(),
  datasetDisplayId: z.string().nullable(),
  datasetName: z.string(),
  tableId: z.string(),
  tableKey: z.string(),
  tableName: z.string(),
  tableVersion: z.number(),
  source: z.enum(['live', 'snapshot']),
  snapshotId: z.string().nullable(),
  snapshotLabel: z.string().nullable(),
  status: z.string(),
  recordedAt: z.string().nullable(),
  values: z.array(resultValueSchema),
  /** Set on the rows of a study's results: the experiment each came from. */
  experimentId: z.string().optional(),
  experimentIdentifier: z.string().optional(),
})

const recordResultsSchema = z.object({
  total: z.number(),
  rows: z.array(resultRowSchema),
})

const studyResultsSchema = recordResultsSchema.extend({
  experiments: z.array(
    z.object({
      experimentId: z.string(),
      identifier: z.string(),
      title: z.string(),
      status: z.string(),
      total: z.number(),
    }),
  ),
})

export type RecordResultValue = z.infer<typeof resultValueSchema>

export type RecordResultRow = z.infer<typeof resultRowSchema>

export type RecordResults = z.infer<typeof recordResultsSchema>

export type StudyResults = z.infer<typeof studyResultsSchema>

export const studyResultsQueryKey = (
  studyId: string,
  includeSnapshots: boolean,
) => ['study-results', studyId, includeSnapshots] as const

export async function fetchStudyResults(
  client: DataClient,
  studyId: string,
  includeSnapshots = false,
): Promise<StudyResults> {
  const raw = await client.rpc<unknown>('study_results', {
    p_study_record_id: studyId,
    p_include_snapshots: includeSnapshots,
    p_limit: RECORD_RESULTS_PAGE,
  })

  return studyResultsSchema.parse(raw)
}

export function useStudyResults(
  studyId: string | undefined,
  includeSnapshots = false,
) {
  return useQuery({
    queryKey: studyResultsQueryKey(studyId ?? '', includeSnapshots),
    queryFn: () =>
      fetchStudyResults(notebookDataClient, studyId ?? '', includeSnapshots),
    enabled: Boolean(studyId),
  })
}

export const RECORD_RESULTS_PAGE = 500

export const recordResultsQueryKey = (
  recordId: string,
  includeSnapshots: boolean,
) => ['record-results', recordId, includeSnapshots] as const

export async function fetchRecordResults(
  client: DataClient,
  recordId: string,
  includeSnapshots = false,
): Promise<RecordResults> {
  const raw = await client.rpc<unknown>('record_results', {
    p_record_id: recordId,
    p_include_snapshots: includeSnapshots,
    p_limit: RECORD_RESULTS_PAGE,
    p_offset: 0,
  })

  return recordResultsSchema.parse(raw)
}

export function useRecordResults(
  recordId: string | undefined,
  includeSnapshots = false,
) {
  return useQuery({
    queryKey: recordResultsQueryKey(recordId ?? '', includeSnapshots),
    queryFn: () =>
      fetchRecordResults(notebookDataClient, recordId ?? '', includeSnapshots),
    enabled: Boolean(recordId),
  })
}

export function resultRowHref(row: RecordResultRow): string {
  if (row.source === 'snapshot' && row.snapshotId)
    return `${datasetVersionPath(row.datasetId, row.snapshotId)}&row=${encodeURIComponent(row.rowId)}`

  const link = row.values.find((value) => value.linksHere)

  return datasetValuePath(row.datasetId, row.rowId, link?.fieldId ?? '')
}

export interface RecordResultGroup {
  tableId: string
  tableName: string
  rows: RecordResultRow[]
}

export function groupRecordResults(
  rows: readonly RecordResultRow[],
): RecordResultGroup[] {
  const groups = new Map<string, RecordResultGroup>()

  for (const row of rows) {
    const group = groups.get(row.tableId) ?? {
      tableId: row.tableId,
      tableName: row.tableName,
      rows: [],
    }

    group.rows.push(row)
    groups.set(row.tableId, group)
  }

  return [...groups.values()]
}

export function groupColumns(group: RecordResultGroup): RecordResultValue[] {
  const columns = new Map<string, RecordResultValue>()

  for (const row of group.rows)
    for (const value of row.values)
      if (!columns.has(value.key)) columns.set(value.key, value)

  return [...columns.values()]
}

export function recordResultsSummary(results: RecordResults) {
  return {
    total: results.total,
    returned: results.rows.length,
    tables: groupRecordResults(results.rows).map((group) => ({
      table: group.tableName,
      rows: group.rows.map((row) => ({
        dataset: row.datasetDisplayId ?? row.datasetName,
        source:
          row.source === 'snapshot'
            ? `snapshot ${row.snapshotLabel ?? ''}`.trim()
            : 'live',
        recordedAt: row.recordedAt,
        values: Object.fromEntries(
          row.values
            .filter((value) => !value.linksHere)
            .map((value) => [
              value.label,
              value.unit ? `${String(value.value)} ${value.unit}` : value.value,
            ]),
        ),
      })),
    })),
  }
}
