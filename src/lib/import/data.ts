import type { InferredType } from '#/lib/import-infer'
import { toJson } from '#/lib/json'

import { z } from 'zod'

import type { DataClient } from '#/lib/data-client'
import { quantityForUnit } from '#/lib/dataset-column-unit'
import { createDataset } from '#/lib/dataset-product'
import { pipelineJsonObjectSchema } from '#/lib/pipelines/types'
import type {
  DatasetImportRecord,
  ImportCommitResponse,
  ImportFileUploadResponse,
  ImportMappingDocument,
  ImportReviewResponse,
} from './types'

export const importQueryKeys = {
  imports: (datasetId: string) => ['import', 'records', datasetId] as const,
  file: (fileId: string) => ['import', 'file', fileId] as const,
}

export class ImportRequestError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'ImportRequestError'
    this.status = status
    this.code = code
  }
}

const errorEnvelope = z.looseObject({
  error: z
    .looseObject({
      code: z.string().optional(),
      message: z.string().optional(),
    })
    .optional(),
})

async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null)

  if (!response.ok) {
    const failure = errorEnvelope.safeParse(body).data

    throw new ImportRequestError(
      response.status,
      failure?.error?.code ?? 'request_failed',
      failure?.error?.message ?? `Import request failed (${response.status}).`,
    )
  }

  if (!body) throw new Error('Import request returned no body.')

  return body
}

export async function uploadImportFile(input: {
  file: File
  datasetId?: string | null
}): Promise<ImportFileUploadResponse> {
  const query = input.datasetId
    ? `?datasetId=${encodeURIComponent(input.datasetId)}`
    : ''

  const response = await fetch(`/api/import/files${query}`, {
    method: 'POST',
    headers: {
      'content-type': input.file.type || 'application/octet-stream',
      'x-import-filename': encodeURIComponent(input.file.name),
    },
    body: input.file,
  })

  return readJson<ImportFileUploadResponse>(response)
}

export async function fetchImportFile(input: {
  fileId: string
  datasetId?: string | null
  sheetName?: string
}): Promise<ImportFileUploadResponse> {
  const query = new URLSearchParams({ fileId: input.fileId })

  if (input.datasetId) query.set('datasetId', input.datasetId)

  if (input.sheetName) query.set('sheetName', input.sheetName)
  const response = await fetch(`/api/import/files?${query.toString()}`)

  return readJson<ImportFileUploadResponse>(response)
}

export type ImportTargetChoice =
  | { mode: 'append'; datasetId: string }
  | {
      mode: 'new'
      workspaceId: string
      schemaVersionId: string
      name: string

      createdByUserId?: string | null

      primaryProjectId?: string | null
    }

export async function resolveImportTarget(
  client: DataClient,
  choice: ImportTargetChoice,
): Promise<{ datasetId: string; created: boolean }> {
  if (choice.mode === 'append') {
    if (!choice.datasetId) throw new Error('Choose a Dataset to import into.')

    return { datasetId: choice.datasetId, created: false }
  }

  const name = choice.name.trim()

  if (!name) throw new Error('Name the new Dataset.')

  if (!choice.schemaVersionId) {
    throw new Error('Choose the Model the new Dataset is built on.')
  }

  const created = await createDataset(client, {
    workspaceId: choice.workspaceId,
    schemaVersionId: choice.schemaVersionId,
    name,
    createdByUserId: choice.createdByUserId ?? null,
    primaryProjectId: choice.primaryProjectId ?? null,
  })

  return { datasetId: created.id, created: true }
}

export interface StructureFieldInput {
  fieldId: string
  key: string
  label: string
  logicalType: InferredType
  unit: string | null
}

export async function createStructureFromFile(
  client: DataClient,
  input: {
    workspaceId: string
    name: string
    fields: StructureFieldInput[]
  },
): Promise<{ schemaVersionId: string }> {
  const created = await client.rpc<{
    schema_definition_id: string
    schema_version_id: string
  }>('create_dataset_structure_from_file', {
    p_workspace_id: input.workspaceId,
    p_name: input.name.trim(),
    p_fields: input.fields.map((field, index) => ({
      field_id: field.fieldId,
      key: field.key,
      label: field.label.trim(),
      logical_type: field.logicalType,
      nullable: true,
      quantity: field.unit ? quantityForUnit(field.unit) : null,
      display_order: index + 1,
    })),
  })

  return { schemaVersionId: created.schema_version_id }
}

export async function reviewImport(input: {
  fileId: string
  datasetId: string
  mapping: ImportMappingDocument
  parserKey?: string | null
  parserVersionId?: string | null
  sheetName?: string | null
}): Promise<ImportReviewResponse> {
  const response = await fetch('/api/import/review', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  })

  return readJson<ImportReviewResponse>(response)
}

export async function commitImport(input: {
  fileId: string
  datasetId: string
  mapping: ImportMappingDocument
  parserKey?: string | null
  parserId?: string | null
  parserVersionId?: string | null
  experimentRecordId?: string | null
  instrumentId?: string | null
  sheetName?: string | null
  idempotencyKey: string
}): Promise<ImportCommitResponse> {
  const response = await fetch('/api/import/commit', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  })

  return readJson<ImportCommitResponse>(response)
}

export async function saveParserMapping(
  client: DataClient,
  input: {
    parserId: string
    targetKey: string
    mapping: ImportMappingDocument
  },
): Promise<void> {
  return client.rpc<void>('save_parser_mapping', {
    p_parser_id: input.parserId,
    p_target_key: input.targetKey,
    p_mapping: pipelineJsonObjectSchema.parse(toJson(input.mapping)),
  })
}

export async function fetchDatasetImports(
  client: DataClient,
  datasetId: string,
): Promise<DatasetImportRecord[]> {
  return client.rpc<DatasetImportRecord[]>('dataset_import_list', {
    p_dataset_id: datasetId,
  })
}
