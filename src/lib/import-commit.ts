import type { ContractGateReport } from '#/lib/data-contracts/types'
import { createRegistryEntry, isDuplicateError } from './bio-registry'
import type { DataClient } from './data-client'
import { validateDatasetRowBatch } from './dataset-product'
import type { DatasetCommitResult, DatasetCommitRow } from './dataset-product'
import { assertPinnedSchemaVersion } from './import-mapping'
import type { MappedImport } from './import-mapping'
import { getSamenessRule } from './registry-sameness'
import { validateSheetRecordBatch } from './sheet-record-mapping'
import {
  pipelineJsonObjectSchema,
  pipelineJsonValueSchema,
} from './pipelines/types'

export interface DatasetImportTarget {
  kind: 'dataset'
  datasetId: string
  expectedRevision: number
  schemaVersionId: string
  fileId: string
  parserId: string
  parserVersionId: string
}

export interface RecordImportTarget {
  kind: 'record'
  projectId: string
  modelKey: string
  recordKind: string
}

export type ImportCommitTarget = DatasetImportTarget | RecordImportTarget

export interface ImportCommitReport {
  ok: boolean
  committed: number
  errors: Array<{ row?: number; code: string; message: string }>
  datasetRevision?: number
  schemaVersionId?: string

  contract?: ContractGateReport
}

export async function validateAndCommitImport(
  client: DataClient,
  target: ImportCommitTarget,
  mapped: MappedImport,
  idempotencyKey: string,
): Promise<ImportCommitReport> {
  if (mapped.errors.length > 0) {
    return {
      ok: false,
      committed: 0,
      errors: mapped.errors.map((error) => ({
        row: error.row,
        code: error.code,
        message: error.message,
      })),
    }
  }

  if (mapped.rows.length === 0) {
    return {
      ok: false,
      committed: 0,
      errors: [{ code: 'empty', message: 'No rows to import.' }],
    }
  }

  if (target.kind === 'dataset') {
    assertPinnedSchemaVersion(mapped.schemaVersionId, target.schemaVersionId)

    return commitDatasetImport(client, target, mapped, idempotencyKey)
  }

  return commitRecordImport(client, target, mapped)
}

async function commitDatasetImport(
  client: DataClient,
  target: DatasetImportTarget,
  mapped: MappedImport,
  idempotencyKey: string,
): Promise<ImportCommitReport> {
  const rows = mapped.rows.map((row): DatasetCommitRow => {
    const payload: DatasetCommitRow = {
      operation: 'create',
      rowId: row.rowId,
      values: row.values,
    }

    if (row.plannedKey) payload.plannedKey = row.plannedKey

    return payload
  })

  const validated = await validateDatasetRowBatch(client, {
    datasetId: target.datasetId,
    expectedRevision: target.expectedRevision,
    rows,
  })

  if (!validated.ok) {
    return datasetReport(validated, target.schemaVersionId, 0)
  }

  const committed = await client.rpc<DatasetCommitResult>(
    'commit_dataset_import',
    {
      p_dataset_id: target.datasetId,
      p_expected_dataset_revision: target.expectedRevision,
      p_rows: pipelineJsonValueSchema.parse(rows),
      p_idempotency_key: idempotencyKey,
      p_file_id: target.fileId,
      p_parser_id: target.parserId,
      p_parser_version_id: target.parserVersionId,
      p_mapping: {},
      p_outcome: { total: rows.length, added: rows.length },
    },
  )

  return datasetReport(
    committed,
    target.schemaVersionId,
    committed.ok ? (committed.rows?.length ?? rows.length) : 0,
  )
}

function datasetReport(
  result: DatasetCommitResult,
  schemaVersionId: string,
  committed: number,
): ImportCommitReport {
  if (result.ok) {
    return {
      ok: true,
      committed,
      errors: [],
      datasetRevision: result.datasetRevision,
      schemaVersionId,
    }
  }

  return {
    ok: false,
    committed: 0,
    schemaVersionId,
    contract: result.contract,
    errors: (result.errors ?? []).map((error) => ({
      row: error.rowIndex,
      code: error.code,
      message: describeImportRpcCode(error.code),
    })),
  }
}

async function commitRecordImport(
  client: DataClient,
  target: RecordImportTarget,
  mapped: MappedImport,
): Promise<ImportCommitReport> {
  const batchRows = mapped.rows.map((row, index) => ({
    rowKey: row.rowId || `import-${index + 1}`,
    operation: 'create' as const,
    title: row.title?.trim() || '',
    values: row.values,
  }))

  const missingTitle = batchRows
    .map((row, index) => ({ row, index }))
    .filter((item) => !item.row.title)

  if (missingTitle.length > 0) {
    return {
      ok: false,
      committed: 0,
      errors: missingTitle.map((item) => ({
        row: item.index + 1,
        code: 'required_value',
        message: 'Record name is required.',
      })),
    }
  }

  const validation = await validateSheetRecordBatch(
    {
      projectId: target.projectId,
      modelKey: target.modelKey,
      rows: batchRows.map((row) => ({
        ...row,
        values: pipelineJsonObjectSchema.parse(row.values),
      })),
    },
    client,
  )

  if (!validation.ok) {
    return {
      ok: false,
      committed: 0,
      errors: validation.rows.flatMap((row) =>
        row.errors.map((error) => ({
          row: row.rowIndex,
          code: error.code,
          message: error.message,
        })),
      ),
    }
  }

  let committed = 0

  const ruled = (await getSamenessRule(client, target.recordKind)) !== null

  const failure = await mapped.rows.reduce<Promise<ImportCommitReport | null>>(
    (previous, row, index) =>
      previous.then(async (prior) => {
        if (prior) return prior

        if (ruled) {
          try {
            await createRegistryEntry(client, {
              projectId: target.projectId,
              kind: target.recordKind,
              title: row.title?.trim() || '',
              customFields: row.values,
              allowDuplicate: false,
            })
            committed += 1
          } catch (error) {
            return {
              ok: false,
              committed,
              errors: [
                {
                  row: index + 1,
                  code: isDuplicateError(error) ? 'duplicate' : 'invalid',
                  message:
                    error instanceof Error
                      ? error.message
                      : 'Could not add the entry.',
                },
              ],
            }
          }

          return null
        }

        await client.rpc('create_model_record', {
          p_project_id: target.projectId,
          p_kind: target.recordKind,
          p_title: row.title?.trim() || '',
          p_status:
            row.status?.trim() || defaultRecordStatus(target.recordKind),
          p_tags: [],
          p_properties: {},
          p_custom_fields: pipelineJsonObjectSchema.parse(row.values),
        })
        committed += 1

        return null
      }),
    Promise.resolve(null),
  )

  if (failure) return failure

  return { ok: true, committed, errors: [] }
}

function defaultRecordStatus(kind: string): string {
  if (kind === 'sample' || kind === 'material') return 'available'

  return 'draft'
}

export function describeImportRpcCode(code: string): string {
  switch (code) {
    case 'contract_failed':
      return 'The data contract does not allow these rows.'
    case 'required_value':
      return 'A required field is missing.'
    case 'invalid_value':
    case 'invalid_value_type':
    case 'coercion_failed':
      return 'A value does not match the Schema field type.'
    case 'unknown_field':
      return 'A field is not on the current Schema Version.'
    case 'stale':
    case 'stale_dataset_revision':
      return 'This Dataset changed elsewhere. Refresh and try again.'
    default:
      return code
  }
}

export const REJECTED_ROWS_PREFIX = 'Nothing was imported.'

export function describeRejectedImport(
  message: string,
  fields: ReadonlyArray<{ id: string; label: string }>,
): string {
  const prefix = 'Dataset import rejected:'

  if (!message.startsWith(prefix)) return message
  const body = message.slice(prefix.length)

  const codes = [
    ...new Set([...body.matchAll(/"code":\s*"(\w+)"/g)].map((m) => m[1])),
  ]

  const labels = [
    ...new Set(
      [...body.matchAll(/"fieldId":\s*"([0-9a-f-]+)"/g)].flatMap((m) => {
        const label = fields.find((field) => field.id === m[1])?.label

        return label ? [label] : []
      }),
    ),
  ]

  const what = codes.length
    ? codes.map((code) => describeImportRpcCode(code)).join(' ')
    : 'The rows do not fit the Dataset.'

  return labels.length
    ? `${REJECTED_ROWS_PREFIX} ${what} Check ${labels.join(', ')}.`
    : `${REJECTED_ROWS_PREFIX} ${what}`
}
