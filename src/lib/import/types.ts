import type { ContractGateReport } from '#/lib/data-contracts/types'

import type { InferredColumn } from '#/lib/import-infer'

export type ImportRowOutcome = 'planned' | 'new' | 'flagged' | 'skipped'

export interface ImportValueFlag {
  fieldId: string
  kind: string
  reason: string
}

export interface ImportMappingEntry {
  source: string
  fieldId: string | null

  unit: string | null

  sourceUnit?: string | null
}

export interface ImportMappingDocument {
  sources: ImportMappingEntry[]

  sheetName?: string
}

export interface ImportParserSummary {
  key: string
  label: string
  format: string
  version: number
  confidence: number
  parserId: string
  parserVersionId: string
  status: string
}

export interface ImportColumnView {
  source: string
  fieldId: string | null
  fieldLabel: string | null
  unit: string | null
  examples: string[]
  status: 'mapped' | 'skipped' | 'unmapped'
  note: string
}

export interface ImportSheetPreview {
  name: string
  headers: string[]
  sampleRows: Array<Record<string, string>>
  rowCount: number
  sheetNames: string[]

  columns?: InferredColumn[]
}

export interface ImportFileUploadResponse {
  ok: boolean
  fileId: string
  filename: string
  mediaType: string | null
  byteSize: number
  checksum: string
  format: string

  datasetId: string | null
  parsed: boolean
  parseError?: string
  parser: ImportParserSummary | null

  approvedParsers?: ImportParserSummary[]

  draftParsers?: ImportParserSummary[]

  recognitionMessage?: string
  sheet: ImportSheetPreview | null
  savedMapping: ImportMappingDocument | null
}

export interface ImportReviewResponse {
  ok: boolean
  expectedRevision: number
  schemaVersionId: string
  summary: {
    total: number
    added: number
    planned: number
    new: number
    flagged: number
    skipped: number
  }

  rows: Array<{
    index: number
    outcome: ImportRowOutcome
    plannedKey: string | null
    plannedRowId: string | null
    flags: ImportValueFlag[]
    values: Record<string, string>
  }>
  columns: ImportColumnView[]
  errors: Array<{ row?: number; code: string; message: string }>
}

export interface ImportCommitResponse {
  ok: boolean
  committed: number
  importId?: string
  snapshotVersionId?: string
  datasetRevision?: number
  outcome?: Record<string, number>

  contract?: ContractGateReport
  errors: Array<{ row?: number; code: string; message: string }>
}

export interface DatasetImportRecord {
  id: string
  dataset_id: string
  experiment_record_id: string | null

  instrument_id?: string | null

  mapping?: Partial<ImportMappingDocument> | null
  parser_id: string | null
  parser_version_id: string | null
  file_id: string | null
  connector_run_id: string | null
  imported_row_ids: string[]
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- JSONB frozen at commit: the parser names its own provenance keys and the receipt decodes them with its own schema (import-receipt-data.ts).
  parser_provenance: Record<string, unknown>
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- JSONB frozen at commit: the source names its own provenance keys and the receipt decodes them with its own schema (import-receipt-data.ts).
  source_provenance: Record<string, unknown>
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- JSONB frozen at commit: the commit counts outcomes it chose, and each reader labels only the keys it knows.
  outcome: Record<string, unknown>
  snapshot_version_id: string | null
  status: string
  error_detail: string | null
  created_at: string
}

export interface ImportControlHint {
  header: string
  pattern: string
}
