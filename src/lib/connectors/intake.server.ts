import type { DataClient } from '../data-client'
import { DataClientError } from '../data-client'
import { listCanonicalDatasetSchemaVersionFields } from '../dataset-schema-definition-rpc'
import type { ImportTargetField } from '../import-mapping'
import { t } from '#/copy'
import {
  ConnectorExecutionError,
  boundedErrorMessage,
} from './enterprise/errors'
import { isXlsxBytes, matrixToCsv, readXlsxMatrices } from '../import-parse'
import { sha256Hex } from './digest'
import { pipelineJsonValueSchema } from '../pipelines/types'
import { ingestInstrumentPayload } from './instrument-ingestion'
import { recordRunSampleResults, sampleResultsFromPayload } from './run-results'
import { detectParserId } from './instrument-parsers'
import { ConverterError } from './converter.server'
import {
  ParserResolutionError,
  resolveParserVersion,
} from './parser-resolution'
import type { ResolvedParser } from './parser-resolution'
import { TabularIngestionError } from './tabular-ingestion'
import type { ConnectorWire } from './types'
import { WebhookParserError } from './webhook-parser'
import type { ParsedInstrumentPayload } from './registry'

export interface IntakeRetained {
  fileRecordId: string
  fileObjectId: string | null
  byteSize: number
  checksum: string
}

export interface IntakeTarget {
  projectId: string
  schemaVersionId: string
  datasetId: string | null
  newDatasetName: string | null
}

export type IntakeSource = 'agent' | 'upload'

export interface IntakeInput {
  client: DataClient
  workspaceId: string
  connector: ConnectorWire
  fileName: string
  bytes: Uint8Array

  retained: IntakeRetained | null
  source: IntakeSource
  triggerKind: 'manual' | 'event'
  target: IntakeTarget

  autoDetect: boolean

  parserKey?: string | null
  instrumentId: string | null

  readWithWebhook?: (parser: ResolvedParser) => Promise<ParsedInstrumentPayload>

  readWithConverter?: (
    parser: ResolvedParser,
  ) => Promise<ParsedInstrumentPayload>

  retryOfRunId?: string | null
}

export interface IntakeResult {
  runId: string
  alreadyCompleted: boolean
  datasetId: string
  datasetRevision: number | null
  rowCount: number
  parser: string
  fileRecordId: string | null
  warnings: string[]
  instrumentRunId: string | null
  instrumentLink: 'linked' | 'skipped' | 'failed'

  samples: { linked: number; unknown: string[] } | null

  experiment: { id: string; identifier: string } | null

  asm: { kept: boolean; measurements: number; converter: string } | null
}

export class IntakeError extends Error {
  readonly status: number
  readonly code: string

  readonly failureId: string | null
  constructor(
    status: number,
    code: string,
    message: string,
    failureId: string | null = null,
  ) {
    super(message)
    this.name = 'IntakeError'
    this.status = status
    this.code = code
    this.failureId = failureId
  }
}

export interface IntakeFailureRow {
  id: string
  connector_id: string
  instrument_id: string | null
  connector_run_id: string | null
  file_record_id: string | null
  file_name: string
  checksum: string | null
  byte_size: number | string | null
  source: IntakeSource
  code: string
  message: string
  parser_key: string | null
  target: ConnectorWire['config']
  status: 'open' | 'resolved' | 'dismissed'
  attempts: number
  created_at: string
  last_attempt_at: string
}

const TRANSIENT = new Set([
  'webhook_unreachable',
  'webhook_timeout',
  'converter_unavailable',
])

export function describeIntakeFailure(
  code: string,
  context: { parser?: string | null; detail?: string | null } = {},
): string {
  const parser = context.parser ?? t('data.intake.reasons.thisParser')
  const detail = (context.detail ?? '').trim()

  switch (code) {
    case 'unsupported_format':
      return t('data.intake.reasons.unsupportedFormat')
    case 'unreadable_workbook':
      return t('data.intake.reasons.unreadableWorkbook')
    case 'parser_unknown':
      return t('data.intake.reasons.parserUnknown', { parser })
    case 'parser_not_approved':
      return t('data.intake.reasons.parserNotApproved', { parser })
    case 'parser_unrecognised':
      return t('data.intake.reasons.parserUnrecognised', { parser })
    case 'parser_unsupported':
      return t('data.intake.reasons.parserUnsupported', { parser })
    case 'webhook_unreachable':
      return t('data.intake.reasons.webhookUnreachable', { parser })
    case 'webhook_timeout':
      return t('data.intake.reasons.webhookTimeout', { parser })
    case 'webhook_no_key':
      return t('data.intake.reasons.webhookNoKey', { parser })
    case 'webhook_address_refused':
      return t('data.intake.reasons.webhookAddressRefused', { parser })
    case 'webhook_bad_answer':
      return t('data.intake.reasons.webhookBadAnswer', { parser, detail })
    case 'webhook_error':
    case 'webhook_refused':
      return t('data.intake.reasons.webhookRefused', { parser, detail })
    case 'converter_unavailable':
      return t('data.intake.reasons.converterUnavailable', { parser })
    case 'converter_failed':
      return t('data.intake.reasons.converterFailed', { parser, detail })
    case 'converter_too_large':
      return t('data.intake.reasons.converterTooLarge')
    case 'converter_unknown':
      return t('data.intake.reasons.converterUnknown', { parser })
    case 'no_rows':
      return t('data.intake.reasons.noRows')
    case 'no_mapping':
      return t('data.intake.reasons.noMapping')
    case 'file_too_large':
      return t('data.intake.reasons.fileTooLarge')
    case 'empty_file':
      return t('data.intake.reasons.emptyFile')
    case 'parse_failed':
      return detail
        ? t('data.intake.reasons.parseFailed', { parser, detail })
        : t('data.intake.reasons.parseFailedPlain', { parser })
    default:
      return detail || t('data.intake.reasons.unknown')
  }
}

async function readIntakeText(bytes: Uint8Array): Promise<string> {
  if (isXlsxBytes(bytes)) {
    const sheet = await readXlsxMatrices(Uint8Array.from(bytes).buffer)
      .then((sheets) => sheets.at(0))
      .catch(() => {
        throw new IntakeError(
          422,
          'unreadable_workbook',
          describeIntakeFailure('unreadable_workbook'),
        )
      })

    if (!sheet)
      throw new IntakeError(
        422,
        'empty_file',
        describeIntakeFailure('empty_file'),
      )

    return matrixToCsv(sheet.matrix)
  }

  if (bytes.subarray(0, 4096).includes(0)) {
    throw new IntakeError(
      415,
      'unsupported_format',
      describeIntakeFailure('unsupported_format'),
    )
  }

  return new TextDecoder('utf-8').decode(bytes)
}

async function linkToInstrument(
  client: DataClient,
  input: {
    workspaceId: string
    instrumentId: string
    fileName: string
    retained: IntakeRetained
    projectId: string
  },
): Promise<string> {
  const identifier = `pickup-${input.retained.checksum.slice(0, 16)}`

  const run = await client.rpc<{ id: string }>('create_instrument_run', {
    p_workspace_id: input.workspaceId,
    p_name: input.fileName.slice(0, 200),
    p_run_identifier: identifier,
    p_instrument_id: input.instrumentId,
    p_project_id: input.projectId,
    p_tags: ['pickup'],
  })

  await client.rpc('start_instrument_run', {
    p_workspace_id: input.workspaceId,
    p_run_id: run.id,
  })
  await client.rpc('register_raw_file', {
    p_workspace_id: input.workspaceId,
    p_run_id: run.id,
    p_filename: input.fileName,
    p_size_bytes: input.retained.byteSize,
    p_checksum: input.retained.checksum,
    p_file_id: input.retained.fileObjectId,
    p_ingestion_status: 'complete',
  })
  await client.rpc('link_run_record', {
    p_workspace_id: input.workspaceId,
    p_run_id: run.id,
    p_linked_record_id: input.retained.fileRecordId,
    p_link_type: 'file',
  })
  await client.rpc('complete_instrument_run', {
    p_workspace_id: input.workspaceId,
    p_run_id: run.id,
  })

  return run.id
}

export async function recordIntakeFailure(
  input: Pick<
    IntakeInput,
    | 'client'
    | 'workspaceId'
    | 'connector'
    | 'fileName'
    | 'retained'
    | 'source'
    | 'target'
  > & {
    code: string
    message: string
    parserKey: string | null
    checksum: string | null
    byteSize: number | null
    runId: string | null
  },
): Promise<string | null> {
  try {
    const row = await input.client.rpc<IntakeFailureRow>(
      'record_intake_failure',
      {
        p_workspace_id: input.workspaceId,
        p_connector_id: input.connector.id,
        p_file_name: input.fileName,
        p_source: input.source,
        p_code: input.code,
        p_message: input.message,
        p_file_record_id: input.retained?.fileRecordId ?? null,
        p_checksum: input.checksum,
        p_byte_size: input.byteSize,
        p_parser_key: input.parserKey,
        p_target: pipelineJsonValueSchema.parse(input.target),
        p_connector_run_id: input.runId,
      },
    )

    return row.id
  } catch {
    return null
  }
}

export async function runIntake(input: IntakeInput): Promise<IntakeResult> {
  const { client, workspaceId, connector, target } = input
  const checksum = input.retained?.checksum || (await sha256Hex(input.bytes))
  let parserKey: string | null = input.parserKey?.trim() || null
  let parserName: string | null = null
  let runId: string | null = null

  const fail = async (
    status: number,
    code: string,
    detail: string | null,
  ): Promise<never> => {
    const message = describeIntakeFailure(code, {
      parser: parserName ?? parserKey,
      detail,
    })

    const failureId = await recordIntakeFailure({
      ...input,
      code,
      message,
      parserKey,
      checksum,
      byteSize: input.retained?.byteSize ?? input.bytes.byteLength,
      runId,
    })

    throw new IntakeError(status, code, message, failureId)
  }

  try {
    const chosenKey =
      parserKey || (!input.autoDetect ? connector.parser_id : null)

    const converterChosen = chosenKey
      ? await resolveParserVersion(client, workspaceId, chosenKey)
          .then((resolved) => resolved.kind === 'converter')
          .catch(() => false)
      : false

    const text = converterChosen ? '' : await readIntakeText(input.bytes)
    parserKey ??=
      input.autoDetect || !connector.parser_id
        ? detectParserId(text)
        : connector.parser_id

    const fieldRows = await listCanonicalDatasetSchemaVersionFields(
      client,
      target.schemaVersionId,
    )

    const fields: ImportTargetField[] = fieldRows
      .filter((field) => field.lifecycle === 'active')
      .map((field) => ({
        id: field.field_id,
        key: field.key,
        label: field.label,
        logicalType: field.logical_type,
        nullable: field.nullable,
        kind: 'dataset-field',
      }))

    if (fields.length === 0) {
      throw new IntakeError(
        422,
        'pickup_not_configured',
        t('data.intake.reasons.noFields'),
      )
    }

    let expectedRevision: number | null = null

    if (target.datasetId) {
      const datasets = await client.list<{
        id: string
        revision: number | string
      }>('datasets', `?id=eq.${target.datasetId}&select=id,revision&limit=1`)

      if (!datasets[0]) {
        throw new IntakeError(
          422,
          'pickup_not_configured',
          t('data.intake.reasons.datasetGone'),
        )
      }

      expectedRevision = Number(datasets[0].revision)
    }

    const result = await ingestInstrumentPayload(client, {
      workspaceId,
      connectorId: connector.id,
      parserId: parserKey,
      readWithWebhook: input.readWithWebhook,
      readWithConverter: input.readWithConverter,
      text,
      fileName: input.fileName,
      fileRecordId: input.retained?.fileRecordId ?? null,
      checksum,
      byteSize: input.retained?.byteSize ?? input.bytes.byteLength,
      triggerKind: input.triggerKind,
      instrumentId: input.instrumentId,
      target: {
        datasetId: target.datasetId,
        expectedRevision,
        newDatasetName: target.datasetId ? null : target.newDatasetName,
        schemaVersionId: target.schemaVersionId,
        fields,
      },
    })

    parserName = result.parser.label

    void client
      .rpc('resolve_intake_failures_for_file', {
        p_connector_id: connector.id,
        p_checksum: checksum,
        p_run_id: result.runId,
      })
      .catch(() => undefined)

    let instrumentRunId: string | null = null
    let instrumentLink: IntakeResult['instrumentLink'] = 'skipped'

    if (input.instrumentId && input.retained) {
      try {
        instrumentRunId = await linkToInstrument(client, {
          workspaceId,
          instrumentId: input.instrumentId,
          fileName: input.fileName,
          retained: input.retained,
          projectId: target.projectId,
        })
        instrumentLink = 'linked'
      } catch {
        instrumentLink = 'failed'
      }
    }

    let samples: IntakeResult['samples'] = null

    if (instrumentRunId && result.parsed) {
      try {
        const named = sampleResultsFromPayload(result.parsed)

        if (named.length > 0) {
          const outcome = await recordRunSampleResults(client, {
            workspaceId,
            runId: instrumentRunId,
            results: named,
          })

          samples = { linked: outcome.linked, unknown: outcome.unknown }
        }
      } catch {
        samples = null
      }
    }

    let asm: IntakeResult['asm'] = null
    const converted = result.parsed?.asm

    if (converted) {
      let kept = false

      if (instrumentRunId) {
        try {
          await client.rpc('record_instrument_run_document', {
            p_run_id: instrumentRunId,
            p_document: converted.document,
            p_converter: converted.converter,
            p_converter_version: converted.converterVersion || null,
            p_image_digest: converted.imageDigest || null,
            p_vendor: converted.vendor || null,
            p_technique: converted.technique || null,
            p_manifest: converted.manifest || null,
            p_measurements: converted.measurements,
            p_device: converted.device,
          })
          kept = true
        } catch {
          kept = false
        }
      }

      asm = {
        kept,
        measurements: converted.measurements,
        converter:
          `${converted.converter} ${converted.converterVersion}`.trim(),
      }
    }

    let experiment: IntakeResult['experiment'] = null

    try {
      const linked = await client.rpc<{
        experimentId: string | null
        experimentIdentifier: string | null
      }>('link_intake_dataset', {
        p_workspace_id: workspaceId,
        p_dataset_id: result.datasetId,
        p_project_id: target.projectId,
        p_run_id: instrumentRunId,
        p_connector_run_id: result.runId,
      })

      if (linked.experimentId && linked.experimentIdentifier)
        experiment = {
          id: linked.experimentId,
          identifier: linked.experimentIdentifier,
        }
    } catch {
      experiment = null
    }

    return {
      runId: result.runId,
      alreadyCompleted: result.alreadyCompleted,
      datasetId: result.datasetId,
      datasetRevision: result.datasetRevision ?? null,
      rowCount: result.rowCount,
      parser: result.parser.identity,
      fileRecordId: input.retained?.fileRecordId ?? null,
      warnings: result.warnings,
      instrumentRunId,
      instrumentLink,
      samples,
      experiment,
      asm,
    }
  } catch (error) {
    if (error instanceof IntakeError) {
      if (error.failureId || error.code === 'pickup_not_configured') throw error

      return fail(error.status, error.code, error.message)
    }

    if (error instanceof ParserResolutionError) {
      parserKey = error.parserKey ?? parserKey

      return fail(422, error.code, error.message)
    }

    if (error instanceof WebhookParserError) {
      return fail(
        TRANSIENT.has(error.code) ? 502 : 422,
        error.code,
        error.message,
      )
    }

    if (error instanceof ConverterError) {
      return fail(
        TRANSIENT.has(error.code) ? 502 : 422,
        error.code,
        error.message,
      )
    }

    if (error instanceof TabularIngestionError) {
      runId = error.runId

      return fail(
        TRANSIENT.has(error.code) ? 502 : 422,
        error.code,
        boundedErrorMessage(error),
      )
    }

    if (error instanceof ConnectorExecutionError) {
      return fail(422, error.code, boundedErrorMessage(error))
    }

    if (
      error instanceof DataClientError &&
      (error.status === 401 || error.status === 403)
    ) {
      throw error
    }

    return fail(422, 'ingestion_failed', boundedErrorMessage(error))
  }
}
