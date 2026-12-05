import type { DataClient } from '../data-client'
import type { ImportColumnMapping, ImportTargetField } from '../import-mapping'
import type { ParsedInstrumentPayload } from './registry'
import {
  ParserResolutionError,
  builtinReader,
  ensureBuiltinParsers,
  parserIdentity,
  readWithColumns,
  resolveParserVersion,
} from './parser-resolution'
import type { ResolvedParser } from './parser-resolution'
import {
  ingestTabularPayload,
  ingestionRequestDigest,
} from './tabular-ingestion'
import type { TabularIngestionResult } from './tabular-ingestion'
import { sha256Hex } from './digest'

export interface InstrumentIngestionInput {
  workspaceId: string
  connectorId: string

  parserId: string

  readWithWebhook?: (parser: ResolvedParser) => Promise<ParsedInstrumentPayload>

  readWithConverter?: (
    parser: ResolvedParser,
  ) => Promise<ParsedInstrumentPayload>

  text: string
  fileName: string

  fileRecordId?: string | null

  checksum?: string | null
  byteSize?: number | null
  triggerKind?: 'manual' | 'scheduled' | 'event'

  instrumentId?: string | null
  target: {
    datasetId?: string | null

    expectedRevision?: number | null

    newDatasetName?: string | null
    schemaVersionId: string
    fields: ImportTargetField[]
  }
  mappings?: ImportColumnMapping[]
}

export interface InstrumentIngestionResult {
  runId: string
  attempt: number
  alreadyCompleted: boolean
  parser: { id: string; version: number; identity: string; label: string }
  metadata: Record<string, string>
  warnings: string[]
  rowCount: number
  datasetId: string
  datasetRevision?: number

  parsed: ParsedInstrumentPayload | null
}

export { ingestionRequestDigest }

function readerFor(
  parser: ResolvedParser,
  input: InstrumentIngestionInput,
): () => ParsedInstrumentPayload | Promise<ParsedInstrumentPayload> {
  if (parser.kind === 'webhook') {
    const readWithWebhook = input.readWithWebhook

    if (!readWithWebhook) {
      throw new ParserResolutionError(
        'parser_unsupported',
        `${parser.name} runs on another service and can’t be used from here.`,
        parser.key,
      )
    }

    return () => readWithWebhook(parser)
  }

  if (parser.kind === 'converter') {
    const readWithConverter = input.readWithConverter

    if (!readWithConverter) {
      throw new ParserResolutionError(
        'parser_unsupported',
        `${parser.name} converts files on the server and can’t be used from here.`,
        parser.key,
      )
    }

    return () => readWithConverter(parser)
  }

  const reader = builtinReader(parser)

  if (reader) return () => reader.parse(input.text)

  if (parser.kind === 'columns')
    return () => readWithColumns(parser, input.text)
  throw new ParserResolutionError(
    'parser_unsupported',
    `${parser.name} can’t read instrument files yet.`,
    parser.key,
  )
}

export async function ingestInstrumentPayload(
  client: DataClient,
  input: InstrumentIngestionInput,
): Promise<InstrumentIngestionResult> {
  await ensureBuiltinParsers(client, input.workspaceId)

  const parser = await resolveParserVersion(
    client,
    input.workspaceId,
    input.parserId,
  )

  const read = readerFor(parser, input)
  const identity = parserIdentity(parser)

  const payloadHash = await sha256Hex(input.text)
  let parsed: ParsedInstrumentPayload | null = null

  const result: TabularIngestionResult = await ingestTabularPayload(client, {
    workspaceId: input.workspaceId,
    connectorId: input.connectorId,
    connectorType: 'instrument',
    parserIdentity: identity,
    parserVersion: {
      parserId: parser.parserId,
      parserVersionId: parser.parserVersionId,
    },
    sheetName: input.fileName,

    parse: async () => {
      parsed = await read()

      return parsed
    },
    source: { kind: 'instrument_upload', fileName: input.fileName },
    fileRecordId: input.fileRecordId ?? null,
    checksum: input.checksum ?? payloadHash,
    byteSize: input.byteSize ?? null,
    triggerKind: input.triggerKind,
    instrumentId: input.instrumentId ?? null,
    target: input.target,
    mappings: input.mappings,
    resultKind: 'instrument_ingestion',

    metadataResultKey: 'instrumentMetadata',
    nameResultKey: 'fileName',
  })

  return {
    runId: result.runId,
    attempt: result.attempt,
    alreadyCompleted: result.alreadyCompleted,
    parser: {
      id: parser.key,
      version: parser.version,
      identity,
      label: parser.name,
    },
    metadata: result.metadata,
    warnings: result.warnings,
    rowCount: result.rowCount,
    datasetId: result.datasetId,
    datasetRevision: result.datasetRevision,
    parsed,
  }
}
