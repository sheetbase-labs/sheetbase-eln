import { z } from 'zod'
import { env } from '../../env.server'
import { recordAddress } from '../record-address'
import { parsePluginName } from '../extensions/points'
import { runExtensionExporter } from '../extensions/data-runtime.server'
import { exportCellValueSchema } from './delimited'
import {
  delimitedHeaderLine,
  delimitedRowLine,
  rowJsonObject,
  isExportFormat,
  xlsxDocument,
  buildExportMeta,
  LIVE_STATE_NOTE,
  VERSION_STATE_NOTE,
  PARQUET_MAX_ROWS,
  XLSX_MAX_ROWS,
  PLUGIN_EXPORT_MAX_ROWS,
} from './serializers'
import type { ExportField, ExportFormat, ExportRow } from './serializers'
import { parquetDocument } from './parquet'
import { buildEvidencePackage, parseEvidencePackage } from './evidence-package'
import { renderRevisionPdf } from './revision-pdf'
import {
  REPORT_CONTENT_TYPES,
  REPORT_FORMATS,
  parseReportHtml,
  reportFileName,
} from './report-document'
import type { ReportFormat } from './report-document'
import { renderReportDocx } from './report-docx'
import { renderReportPdf } from './report-pdf'
import {
  auditEventMatchesCategory,
  auditEventsCsv,
  auditEventsPageSchema,
  auditEventsRpcArgs,
  auditHistoryCategories,
} from '../audit-history'
import type { AuditEventWire } from '../audit-history'

import {
  recordDataExportReceipt,
  requestErrorResponse,
  resolvePersonalAuth,
  resolveSessionAuth,
  postgrestRpc,
  postgrestSelect,
} from '../request-auth'
import type { SessionAuthContext, SessionAuthDeps } from '../request-auth'

const PAGE_SIZE = 1000

interface DatasetWire {
  id: string
  workspace_id: string
  name: string
  description: string | null
  lifecycle: string
  revision: number | string
  schema_version_id: string
}

interface SchemaFieldWire {
  field_id: string
  key: string
  label: string
  logical_type: string
  nullable: boolean
  quantity: { kind?: string; dimension?: string; storageUnit?: string } | null
}

interface QueryRowsResult {
  rows: ExportRow[]
  totalCount?: number
  hasMore?: boolean
  datasetRevision?: number | string
}

function exportResponse(
  body: BodyInit,
  contentType: string,
  filename: string,
): Response {
  return new Response(body, {
    headers: {
      'content-type': contentType,
      'content-disposition': `attachment; filename="${filename}"`,
      'cache-control': 'no-store',
    },
  })
}

function binaryExportResponse(
  bytes: Uint8Array,
  contentType: string,
  filename: string,
): Response {
  const body =
    bytes.buffer instanceof ArrayBuffer
      ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      : new Uint8Array(bytes)

  return exportResponse(body, contentType, filename)
}

async function insertReceipt(input: {
  workspaceId: string
  actorUserId: string
  objectType:
    | 'dataset'
    | 'dataset_version'
    | 'sheet_instance'
    | 'record'
    | 'revision'
    | 'report_generation'
  objectId: string
  format: string
  rowCount?: number | null
  byteSize?: number | null
}): Promise<void> {
  await recordDataExportReceipt(input)
}

/**
 * Buffers at most `limit` rows. Returns `null` as soon as one more row
 * arrives, leaving the early `return` to close the source iterator so a
 * large export is never fully loaded into memory.
 */
export async function collectRowsUpTo<Row, Out>(
  rows: AsyncIterable<Row>,
  limit: number,
  map: (row: Row) => Out,
): Promise<Out[] | null> {
  const all: Out[] = []

  for await (const row of rows) {
    if (all.length >= limit) return null
    all.push(map(row))
  }

  return all
}

function oversizeResponse(what: string, limit: number): Response {
  return requestErrorResponse(
    413,
    'oversize',
    `${what} is limited to ${limit.toLocaleString('en-GB')} rows. Use CSV or TSV streaming for larger datasets.`,
  )
}

export function streamedRows(args: {
  objectType: 'dataset' | 'dataset_version' | 'sheet_instance'
  target: { workspaceId: string; objectId: string }
  format: string
  filename: string
  contentType: string
  context: SessionAuthContext
  rows: AsyncIterable<ExportRow>
  renderHeader?: () => string | null
  renderRow: (row: ExportRow, isFirst: boolean) => string
  renderFooter?: () => string | null
  recordReceipt?: typeof insertReceipt
}): Response {
  const recordReceipt = args.recordReceipt ?? insertReceipt
  const encoder = new TextEncoder()
  let exportedRows = 0
  let iterator: AsyncIterator<ExportRow> | null = null
  let headerSent = false
  let isFirst = true
  let finished = false

  const stream = new ReadableStream<Uint8Array>({
    start() {
      iterator = args.rows[Symbol.asyncIterator]()
    },
    async pull(controller) {
      if (finished) return

      try {
        if (!headerSent) {
          headerSent = true
          const header = args.renderHeader?.()

          if (header !== null && header !== undefined) {
            controller.enqueue(encoder.encode(header))

            return
          }
        }

        if (!iterator) {
          finished = true
          controller.close()

          return
        }

        const next = await iterator.next()

        if (!next.done) {
          controller.enqueue(
            encoder.encode(args.renderRow(next.value, isFirst)),
          )
          isFirst = false
          exportedRows += 1

          return
        }

        finished = true

        await recordReceipt({
          actorUserId: args.context.userId,
          workspaceId: args.target.workspaceId,
          objectType: args.objectType,
          objectId: args.target.objectId,
          format: args.format,
          rowCount: exportedRows,
        })

        const footer = args.renderFooter?.()

        if (footer !== null && footer !== undefined) {
          controller.enqueue(encoder.encode(footer))
        }

        controller.close()
      } catch (error) {
        finished = true
        await iterator?.return?.().catch(() => undefined)
        controller.error(error)
      }
    },
    async cancel() {
      finished = true
      await iterator?.return?.().catch(() => undefined)
    },
  })

  return exportResponse(stream, args.contentType, args.filename)
}

interface DatasetTarget {
  workspaceId: string
  objectId: string
  name: string
  description: string | null
  lifecycle: string
  sourceRevision: number | string
  schemaVersionId: string
  kind: 'sheetbase.dataset.export' | 'sheetbase.dataset-version.export'
  state: 'live' | 'version'
  versionInfo?: {
    datasetVersionId: string
    sourceDatasetRevision: number | string
    label: string
    schemaVersionId: string
  }
}

export async function loadDatasetFields(
  token: string,
  schemaVersionId: string,
): Promise<ExportField[]> {
  const res = await postgrestSelect<SchemaFieldWire[]>(
    'dataset_schema_version_fields',
    `schema_version_id=eq.${schemaVersionId}&lifecycle=eq.active&order=display_order.asc&select=field_id,key,label,logical_type,nullable,quantity`,
    token,
  )

  if (res.status >= 400) throw new Error('Could not load export schema.')

  const fields = z
    .array(
      z.object({
        field_id: z.uuid(),
        key: z.string(),
        label: z.string(),
        logical_type: z.string(),
        nullable: z.boolean(),
        quantity: z.object({ storageUnit: z.string().optional() }).nullable(),
      }),
    )
    .parse(res.body)

  return fields.map((f) => ({
    id: f.field_id,
    key: f.key,
    label: f.label,
    logicalType: f.logical_type,
    nullable: f.nullable,
    unit: f.quantity?.storageUnit ?? null,
  }))
}

const queryRowsSchema = z.object({
  rows: z.array(
    z.object({
      rowId: z.uuid(),
      revision: z.union([z.number(), z.string()]),
      values: z.record(z.string(), exportCellValueSchema),
    }),
  ),
  totalCount: z.number().int().nonnegative(),
  datasetRevision: z.union([z.number(), z.string()]).optional(),
})

export function pagedRows(
  rpcName: string,
  args: Parameters<typeof postgrestRpc>[1],
  token: string,
  liveDataset?: {
    id: string
    revision: number | string
    schemaVersionId: string
  },
) {
  let totalCount: number | null = null

  async function* iterate(): AsyncIterable<ExportRow> {
    let offset = 0

    for (;;) {
      const page = await postgrestRpc<QueryRowsResult>(
        rpcName,
        { ...args, p_offset: offset, p_limit: PAGE_SIZE },
        token,
      )

      if (page.status >= 400) throw new Error('Could not load export rows.')
      const body = queryRowsSchema.parse(page.body)

      if (totalCount === null) {
        totalCount = body.totalCount
      }

      if (
        body.totalCount !== totalCount ||
        (liveDataset &&
          String(body.datasetRevision) !== String(liveDataset.revision))
      ) {
        throw new Error(
          'Dataset changed during export. Retry or export a Dataset Version.',
        )
      }

      if (
        body.rows.length !==
        Math.min(PAGE_SIZE, Math.max(0, totalCount - offset))
      ) {
        throw new Error('Incomplete export page.')
      }

      for (const row of body.rows) yield row
      offset += body.rows.length

      if (offset >= totalCount) break
    }

    if (liveDataset) {
      const current = await postgrestSelect<DatasetWire[]>(
        'datasets',
        `id=eq.${liveDataset.id}&select=revision,schema_version_id&limit=1`,
        token,
      )

      const metadata = z
        .array(
          z.object({
            revision: z.union([z.number(), z.string()]),
            schema_version_id: z.uuid(),
          }),
        )
        .parse(current.body)

      if (
        current.status >= 400 ||
        metadata.length !== 1 ||
        String(metadata[0].revision) !== String(liveDataset.revision) ||
        metadata[0].schema_version_id !== liveDataset.schemaVersionId
      ) {
        throw new Error(
          'Dataset changed during export. Retry or export a Dataset Version.',
        )
      }
    }
  }

  return { rows: iterate(), totalCount: () => totalCount }
}

export async function handleDatasetExport(
  request: Request,
  datasetId: string,
  deps: SessionAuthDeps,
  variant: 'live' | 'version' = 'live',
): Promise<Response> {
  const auth = await resolveSessionAuth(request.headers, deps)

  if (!auth.ok) {
    return requestErrorResponse(auth.status, auth.code, auth.message)
  }

  const { context } = auth

  const url = new URL(request.url)
  const formatParam = url.searchParams.get('format') ?? 'csv'
  const pluginFormat = parsePluginName(formatParam)

  if (!pluginFormat && !isExportFormat(formatParam)) {
    return requestErrorResponse(400, 'invalid_format', 'Unknown export format.')
  }

  const format: ExportFormat =
    !pluginFormat && isExportFormat(formatParam) ? formatParam : 'json'

  let dataset: DatasetWire | null = null

  if (variant === 'live') {
    const datasetRes = await postgrestSelect<DatasetWire[]>(
      'datasets',
      `id=eq.${encodeURIComponent(datasetId)}&select=id,workspace_id,name,description,lifecycle,revision,schema_version_id&limit=1`,
      context.token,
    )

    const list = Array.isArray(datasetRes.body) ? datasetRes.body : []

    if (datasetRes.status >= 400) {
      return requestErrorResponse(
        502,
        'upstream_error',
        'Could not load dataset.',
      )
    }

    if (list.length === 0) {
      return requestErrorResponse(404, 'not_found', 'Dataset not found.')
    }

    dataset = list[0]
  }

  const target: DatasetTarget =
    variant === 'live' && dataset
      ? {
          workspaceId: dataset.workspace_id,
          objectId: dataset.id,
          name: dataset.name,
          description: dataset.description,
          lifecycle: dataset.lifecycle,
          sourceRevision: dataset.revision,
          schemaVersionId: dataset.schema_version_id,
          kind: 'sheetbase.dataset.export',
          state: 'live',
        }
      : {
          workspaceId: '',
          objectId: datasetId,
          name: '',
          description: null,
          lifecycle: '',
          sourceRevision: '',
          schemaVersionId: '',
          kind: 'sheetbase.dataset-version.export',
          state: 'version',
        }

  let rpcName = 'query_dataset_rows'

  let rpcArgs: { p_dataset_id: string } | { p_dataset_version_id: string } = {
    p_dataset_id: datasetId,
  }

  if (variant === 'version') {
    const versionRes = await postgrestSelect<
      Array<{
        id: string
        dataset_id: string
        workspace_id: string
        label: string
        source_dataset_revision: number | string
        schema_version_id: string
      }>
    >(
      'dataset_versions',
      `id=eq.${encodeURIComponent(datasetId)}&select=id,dataset_id,workspace_id,label,source_dataset_revision,schema_version_id&limit=1`,
      context.token,
    )

    const versions = Array.isArray(versionRes.body) ? versionRes.body : []

    if (versionRes.status >= 400 || versions.length === 0) {
      return requestErrorResponse(
        404,
        'not_found',
        'Dataset Version not found.',
      )
    }

    const version = versions[0]
    target.workspaceId = version.workspace_id
    target.objectId = version.id
    target.sourceRevision = version.source_dataset_revision
    target.schemaVersionId = version.schema_version_id
    target.name = version.label
    target.versionInfo = {
      datasetVersionId: version.id,
      sourceDatasetRevision: version.source_dataset_revision,
      label: version.label,
      schemaVersionId: version.schema_version_id,
    }
    rpcName = 'query_dataset_version_rows'
    rpcArgs = { p_dataset_version_id: version.id }
  }

  const fields = await loadDatasetFields(context.token, target.schemaVersionId)

  const meta = buildExportMeta({
    kind: target.kind,
    state: target.state,
    objectId: target.objectId,
    workspaceId: target.workspaceId,
    name: target.name,
    fields,
    sourceRevision: target.sourceRevision,
    datasetVersion: target.versionInfo,
    notes: [target.state === 'version' ? VERSION_STATE_NOTE : LIVE_STATE_NOTE],
  })

  const base = `${slug(target.name)}-${target.state}`
  const filename = `${base}.${format}`

  const rows = pagedRows(
    rpcName,
    rpcArgs,
    context.token,
    variant === 'live'
      ? {
          id: datasetId,
          revision: target.sourceRevision,
          schemaVersionId: target.schemaVersionId,
        }
      : undefined,
  )

  if (pluginFormat) {
    const jsonRow = z.record(z.string(), z.json())

    const all = await collectRowsUpTo(
      rows.rows,
      PLUGIN_EXPORT_MAX_ROWS,
      (row) =>
        jsonRow.parse(
          Object.fromEntries(
            fields.map((field) => [field.key, row.values[field.id] ?? null]),
          ),
        ),
    )

    if (!all)
      return oversizeResponse('This plugin export', PLUGIN_EXPORT_MAX_ROWS)
    let made: Awaited<ReturnType<typeof runExtensionExporter>>

    try {
      made = await runExtensionExporter({
        workspaceId: target.workspaceId,
        actorUserId: context.userId,
        extensionKey: pluginFormat.key,
        exporterId: pluginFormat.id,
        name: base,
        rows: all,
        options: {},
      })
    } catch (error) {
      return requestErrorResponse(
        422,
        'plugin_export_failed',
        error instanceof Error ? error.message : 'The plugin export failed.',
      )
    }

    const bytes =
      made.encoding === 'base64'
        ? Buffer.from(made.content, 'base64')
        : Buffer.from(made.content, 'utf8')

    await insertReceipt({
      actorUserId: context.userId,
      workspaceId: target.workspaceId,
      objectType: variant === 'version' ? 'dataset_version' : 'dataset',
      objectId: target.objectId,
      format: formatParam.slice(0, 40),
      rowCount: all.length,
      byteSize: bytes.byteLength,
    })

    return new Response(bytes, {
      headers: {
        'Content-Type': made.mime,
        'Content-Disposition': `attachment; filename="${made.filename}"`,
        'Cache-Control': 'no-store',
      },
    })
  }

  if (format === 'xlsx') {
    const all = await collectRowsUpTo(rows.rows, XLSX_MAX_ROWS, (row) => row)

    if (!all) return oversizeResponse('Excel (.xlsx) export', XLSX_MAX_ROWS)

    const metaLines: Array<[string, string]> = [
      ['kind', String(meta.kind)],
      ['state', String(meta.state)],
      ['objectId', String(meta.objectId)],
      ['sourceRevision', String(meta.sourceRevision ?? '')],
    ]

    const notes = meta.notes

    if (Array.isArray(notes)) {
      for (const note of notes) metaLines.push(['note', String(note)])
    }

    for (const f of fields) {
      metaLines.push([
        `field:${f.key}`,
        `${f.logicalType}${f.unit ? ` (${f.unit})` : ''}${f.nullable ? '' : ' required'}`,
      ])
    }

    const bytes = await xlsxDocument(fields, all, metaLines)
    await insertReceipt({
      actorUserId: context.userId,
      workspaceId: target.workspaceId,
      objectType: variant === 'version' ? 'dataset_version' : 'dataset',
      objectId: target.objectId,
      format,
      rowCount: all.length,
      byteSize: bytes.byteLength,
    })

    return binaryExportResponse(
      bytes,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      filename,
    )
  }

  if (format === 'parquet') {
    const all: ExportRow[] = []

    for await (const row of rows.rows) {
      all.push(row)

      if (all.length > PARQUET_MAX_ROWS) break
    }

    let bytes: Uint8Array

    try {
      bytes = await parquetDocument(fields, all)
    } catch (error) {
      return requestErrorResponse(
        413,
        'oversize',
        error instanceof Error ? error.message : 'Parquet export too large.',
      )
    }

    await insertReceipt({
      actorUserId: context.userId,
      workspaceId: target.workspaceId,
      objectType: variant === 'version' ? 'dataset_version' : 'dataset',
      objectId: target.objectId,
      format,
      rowCount: all.length,
      byteSize: bytes.byteLength,
    })

    return binaryExportResponse(bytes, 'application/octet-stream', filename)
  }

  if (format === 'csv' || format === 'tsv') {
    const delimiter = format === 'csv' ? ',' : '\t'

    return streamedRows({
      objectType: variant === 'version' ? 'dataset_version' : 'dataset',
      target,
      format,
      filename,
      contentType:
        format === 'csv'
          ? 'text/csv; charset=utf-8'
          : 'text/tab-separated-values; charset=utf-8',
      context,
      rows: rows.rows,
      renderHeader: () => delimitedHeaderLine(fields, delimiter) + '\r\n',
      renderRow: (row) => delimitedRowLine(fields, row, delimiter) + '\r\n',
    })
  }

  return streamedRows({
    objectType: variant === 'version' ? 'dataset_version' : 'dataset',
    target,
    format,
    filename,
    contentType: 'application/json; charset=utf-8',
    context,
    rows: rows.rows,
    renderHeader: () =>
      format === 'ndjson'
        ? null
        : '{"_meta":' + JSON.stringify(meta) + ',"rows":[',
    renderRow: (row, isFirst) =>
      format === 'ndjson'
        ? JSON.stringify(rowJsonObject(row)) + '\n'
        : (isFirst ? '' : ',') + JSON.stringify(rowJsonObject(row)),
    renderFooter: () => (format === 'ndjson' ? null : ']}'),
  })
}

function slug(name: string): string {
  return (
    name
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'dataset'
  )
}

const sheetExportFieldSchema = z.looseObject({
  fieldId: z.string().optional().catch(undefined),
  key: z.string().optional().catch(undefined),
  label: z.string().optional().catch(undefined),
  logicalType: z.string().optional().catch(undefined),
  lifecycle: z.string().optional().catch(undefined),
  nullable: z.boolean().optional().catch(undefined),
  quantity: z
    .looseObject({ storageUnit: z.string().optional().catch(undefined) })
    .nullish()
    .catch(undefined),
})

type SheetExportField = z.output<typeof sheetExportFieldSchema>

const sheetInstanceStateWireSchema = z.looseObject({
  localFields: z.array(sheetExportFieldSchema).optional().catch(undefined),
  localValues: z
    .record(z.string(), z.record(z.string(), exportCellValueSchema))
    .optional()
    .catch(undefined),
  presentation: z
    .looseObject({
      columnOrder: z.array(z.string()).optional().catch(undefined),
      hiddenColumnIds: z.array(z.string()).optional().catch(undefined),
    })
    .optional()
    .catch(undefined),
})

interface SheetInstanceWire {
  id: string
  workspace_id: string
  project_id: string | null
  notebook_record_id: string | null
  name: string
  lifecycle: string
  revision: number | string
  state: unknown
}

function fieldKey(field: SheetExportField, fallback: string): string {
  return field.key ?? fallback
}

export async function handleSheetInstanceExport(
  request: Request,
  instanceId: string,
  deps: SessionAuthDeps,
): Promise<Response> {
  const auth = await resolveSessionAuth(request.headers, deps)

  if (!auth.ok)
    return requestErrorResponse(auth.status, auth.code, auth.message)
  const { context } = auth

  const formatParam = new URL(request.url).searchParams.get('format') ?? 'json'

  if (!isExportFormat(formatParam)) {
    return requestErrorResponse(400, 'invalid_format', 'Unknown export format.')
  }

  const res = await postgrestSelect<SheetInstanceWire[]>(
    'sheet_instances',
    `id=eq.${encodeURIComponent(instanceId)}&select=id,workspace_id,project_id,notebook_record_id,name,lifecycle,revision,state&limit=1`,
    context.token,
  )

  const instances = Array.isArray(res.body) ? res.body : []

  if (res.status >= 400 || instances.length === 0) {
    return requestErrorResponse(404, 'not_found', 'Sheet Instance not found.')
  }

  const instance = instances[0]

  const state =
    sheetInstanceStateWireSchema.safeParse(instance.state).data ?? {}

  const activeFields = (state.localFields ?? []).filter(
    (f) => f.lifecycle === undefined || f.lifecycle === 'active',
  )

  const presentation = state.presentation ?? {}

  const order = presentation.columnOrder ?? []

  const orderedIds = new Set(order)

  const hidden = new Set(presentation.hiddenColumnIds ?? [])

  const ordered = [
    ...order
      .map((id) => activeFields.find((f) => f.fieldId === id))
      .filter(
        (f): f is SheetExportField =>
          f !== undefined && !hidden.has(f.fieldId ?? ''),
      ),
    ...activeFields.filter(
      (f) => !orderedIds.has(f.fieldId ?? '') && !hidden.has(f.fieldId ?? ''),
    ),
  ]

  const fields: ExportField[] = ordered.map((f, index) => ({
    id: f.fieldId ?? '',
    key: fieldKey(f, `field_${index + 1}`),

    label: f.label ?? f.fieldId ?? '',

    logicalType: f.logicalType ?? 'text',
    nullable: f.nullable !== false,
    unit: f.quantity?.storageUnit ?? null,
  }))

  const rawRows: ExportRow[] = Object.entries(state.localValues ?? {}).map(
    ([rowKey, values]) => ({
      rowId: rowKey,
      revision: instance.revision,
      values,
    }),
  )

  const meta = buildExportMeta({
    kind: 'sheetbase.sheet-instance.export',
    state: 'live',
    objectId: instance.id,
    workspaceId: instance.workspace_id,
    name: instance.name,
    fields,
    sourceRevision: instance.revision,
    notes: [LIVE_STATE_NOTE],
  })

  const filename = `${slug(instance.name)}-sheet.${formatParam}`

  async function recordSheetReceipt(byteSize?: number | null): Promise<void> {
    await insertReceipt({
      actorUserId: context.userId,
      workspaceId: instance.workspace_id,
      objectType: 'sheet_instance',
      objectId: instance.id,
      format: formatParam,
      rowCount: formatParam === 'json' ? null : rawRows.length,
      byteSize: byteSize ?? null,
    })
  }

  if (formatParam === 'json') {
    const doc = {
      _meta: meta,
      sheetInstance: {
        id: instance.id,
        name: instance.name,
        projectId: instance.project_id,
        notebookRecordId: instance.notebook_record_id,
        lifecycle: instance.lifecycle,
        revision: instance.revision,
        state,
      },
    }

    const body = JSON.stringify(doc, null, 2)
    await recordSheetReceipt(new TextEncoder().encode(body).byteLength)

    return exportResponse(body, 'application/json; charset=utf-8', filename)
  }

  if (formatParam === 'xlsx') {
    if (rawRows.length > XLSX_MAX_ROWS)
      return oversizeResponse('Excel (.xlsx) export', XLSX_MAX_ROWS)

    const metaLines: Array<[string, string]> = [
      ['kind', String(meta.kind)],
      ['state', 'live'],
      ['objectId', instance.id],
      ['revision', String(instance.revision)],
      ['note', LIVE_STATE_NOTE],
    ]

    for (const f of fields) {
      metaLines.push([`field:${f.key}`, String(f.logicalType)])
    }

    const bytes = await xlsxDocument(fields, rawRows, metaLines)
    await recordSheetReceipt(bytes.byteLength)

    return binaryExportResponse(
      bytes,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      filename,
    )
  }

  if (formatParam === 'parquet') {
    let bytes: Uint8Array

    try {
      bytes = await parquetDocument(fields, rawRows)
    } catch (error) {
      return requestErrorResponse(
        413,
        'oversize',
        error instanceof Error ? error.message : 'Parquet export too large.',
      )
    }

    await recordSheetReceipt(bytes.byteLength)

    return binaryExportResponse(bytes, 'application/octet-stream', filename)
  }

  const delimiter = formatParam === 'csv' ? ',' : '\t'
  const encoder = new TextEncoder()

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(
        encoder.encode(delimitedHeaderLine(fields, delimiter) + '\r\n'),
      )

      for (const row of rawRows) {
        controller.enqueue(
          encoder.encode(delimitedRowLine(fields, row, delimiter) + '\r\n'),
        )
      }

      controller.close()
    },
  })

  await recordSheetReceipt(null)

  return exportResponse(
    stream,
    formatParam === 'csv'
      ? 'text/csv; charset=utf-8'
      : 'text/tab-separated-values; charset=utf-8',
    filename,
  )
}

interface BlockWire {
  id: string
  type: string
  payload: unknown
  payload_schema_version: number
  order: number
}

interface RecordLinkWire {
  target_identifier: string
  target_kind: string
  link_type: string
  target_record_id: string | null
}

export async function handleRecordExport(
  request: Request,
  recordId: string,
  deps: SessionAuthDeps,
): Promise<Response> {
  const auth = await resolveSessionAuth(request.headers, deps)

  if (!auth.ok)
    return requestErrorResponse(auth.status, auth.code, auth.message)
  const { context } = auth

  const formatParam = new URL(request.url).searchParams.get('format') ?? 'json'

  if (formatParam !== 'json') {
    return requestErrorResponse(
      400,
      'invalid_format',
      'Record exports support JSON only.',
    )
  }

  const records = await postgrestSelect<
    Array<{
      id: string
      workspace_id: string
      identifier: string
      title: string
      kind: string
      status: string
      tags: string[]
      properties: unknown
      custom_fields: unknown
      structure_version: number
      metadata_version: number
      archived_at: string | null
      locked_at: string | null
    }>
  >(
    'records',
    `id=eq.${encodeURIComponent(recordId)}&select=id,workspace_id,identifier,title,kind,status,tags,properties,custom_fields,structure_version,metadata_version,archived_at,locked_at&limit=1`,
    context.token,
  )

  const list = Array.isArray(records.body) ? records.body : []

  if (records.status >= 400 || list.length === 0) {
    return requestErrorResponse(404, 'not_found', 'Record not found.')
  }

  const record = list[0]

  const [blocksRes, linksRes] = await Promise.all([
    postgrestSelect<BlockWire[]>(
      'blocks',
      `record_id=eq.${encodeURIComponent(record.id)}&select=id,type,payload,payload_schema_version,order&order=order.asc`,
      context.token,
    ),
    postgrestSelect<RecordLinkWire[]>(
      'record_links',
      `source_record_id=eq.${encodeURIComponent(record.id)}&select=target_identifier,target_kind,link_type,target_record_id`,
      context.token,
    ),
  ])

  const doc = {
    _meta: buildExportMeta({
      kind: 'sheetbase.record.export',

      state: 'live',
      objectId: record.id,
      workspaceId: record.workspace_id,
      name: record.title,
      notes: [LIVE_STATE_NOTE],
    }),
    record: {
      address: recordAddress(env.BETTER_AUTH_URL, record.id),
      identifier: record.identifier,
      title: record.title,
      kind: record.kind,
      status: record.status,
      tags: record.tags,
      properties: record.properties,
      customFields: record.custom_fields,
      structureVersion: record.structure_version,
      metadataVersion: record.metadata_version,
      locked: record.locked_at !== null,
      archived: record.archived_at !== null,
    },
    blocks: (Array.isArray(blocksRes.body) ? blocksRes.body : []).map((b) => ({
      id: b.id,
      type: b.type,
      order: b.order,
      payloadSchemaVersion: b.payload_schema_version,
      payload: b.payload,
    })),
    links: (Array.isArray(linksRes.body) ? linksRes.body : []).map((link) => ({
      ...link,
      address: link.target_record_id
        ? recordAddress(env.BETTER_AUTH_URL, link.target_record_id)
        : null,
    })),
  }

  const body = JSON.stringify(doc, null, 2)
  await insertReceipt({
    actorUserId: context.userId,
    workspaceId: record.workspace_id,
    objectType: 'record',
    objectId: record.id,
    format: 'json',
    byteSize: new TextEncoder().encode(body).byteLength,
  })

  const filename = `${slug(record.identifier)}-notebook.json`

  return exportResponse(body, 'application/json; charset=utf-8', filename)
}

export async function handleRecordAuditExport(
  request: Request,
  recordId: string,
  deps: SessionAuthDeps,
): Promise<Response> {
  const auth = await resolveSessionAuth(request.headers, deps)

  if (!auth.ok)
    return requestErrorResponse(auth.status, auth.code, auth.message)
  const { context } = auth
  const search = new URL(request.url).searchParams

  const filter = z
    .object({
      recordId: z.uuid(),
      category: z.enum(auditHistoryCategories),
      actor: z.string().min(1).max(256).nullable(),
      before: z.coerce.number().int().positive(),
    })
    .safeParse({
      recordId,
      category: search.get('category') ?? 'all',
      actor: search.get('actor'),
      before: search.get('before'),
    })

  if (!filter.success)
    return requestErrorResponse(
      400,
      'invalid_filter',
      'Invalid audit selection.',
    )

  const records = await postgrestSelect<Array<{ id: string }>>(
    'records',
    `id=eq.${recordId}&select=id&limit=1`,
    context.token,
  )

  if (records.status >= 500)
    return requestErrorResponse(502, 'upstream_error', 'Audit is unavailable.')

  if (
    records.status >= 400 ||
    !Array.isArray(records.body) ||
    !records.body.length
  )
    return requestErrorResponse(404, 'not_found', 'Record not found.')

  const events: AuditEventWire[] = []
  let beforeSequence = filter.data.before

  for (;;) {
    const result = await postgrestRpc(
      'audit_events',
      auditEventsRpcArgs({
        object: recordId,
        actorUserId: filter.data.actor ?? undefined,
        beforeSequence,
        limit: 200,
      }),
      context.token,
    )

    if (result.status >= 500)
      return requestErrorResponse(
        502,
        'upstream_error',
        'Audit is unavailable.',
      )

    if (result.status >= 400)
      return requestErrorResponse(404, 'not_found', 'Record not found.')
    const parsed = auditEventsPageSchema.safeParse(result.body)

    if (!parsed.success)
      return requestErrorResponse(502, 'upstream_error', 'Invalid audit page.')
    const page = parsed.data
    events.push(
      ...page.events.filter((event) =>
        auditEventMatchesCategory(event, filter.data.category),
      ),
    )

    if (!page.hasMore) break

    if (page.nextCursor === null || page.nextCursor >= beforeSequence)
      return requestErrorResponse(
        502,
        'upstream_error',
        'Invalid audit cursor.',
      )
    beforeSequence = page.nextCursor
  }

  const body = auditEventsCsv(events)
  await insertReceipt({
    workspaceId: context.workspaceId,
    actorUserId: context.userId,
    objectType: 'record',
    objectId: recordId,
    format: 'audit-csv',
    rowCount: events.length,
    byteSize: new TextEncoder().encode(body).byteLength,
  })

  return exportResponse(
    body,
    'text/csv; charset=utf-8',
    `audit-${recordId}.csv`,
  )
}

export async function handleRevisionEvidencePackage(
  request: Request,
  revisionId: string,
  deps: SessionAuthDeps,
): Promise<Response> {
  const auth = await resolveSessionAuth(request.headers, deps)

  if (!auth.ok)
    return requestErrorResponse(auth.status, auth.code, auth.message)
  const { context } = auth

  const rpcRes = await postgrestRpc<unknown>(
    'revision_evidence_package',
    { p_revision_id: revisionId },
    context.token,
  )

  if (rpcRes.status >= 400 || !rpcRes.body) {
    return requestErrorResponse(404, 'not_found', 'Revision not found.')
  }

  const pkg = parseEvidencePackage(rpcRes.body)
  const bytes = await buildEvidencePackage(pkg)

  await insertReceipt({
    actorUserId: context.userId,
    workspaceId: pkg.revision.workspaceId,
    objectType: 'revision',
    objectId: pkg.revision.id,
    format: 'evidence-package-zip',
    byteSize: bytes.byteLength,
  })

  return binaryExportResponse(
    bytes,
    'application/zip',
    `evidence-${pkg.revision.id}.zip`,
  )
}

export async function handleRevisionSignedBundle(
  request: Request,
  revisionId: string,
  deps: SessionAuthDeps,
): Promise<Response> {
  const auth = await resolveSessionAuth(request.headers, deps)

  if (!auth.ok)
    return requestErrorResponse(auth.status, auth.code, auth.message)
  const { context } = auth

  const rpcRes = await postgrestRpc<unknown>(
    'revision_evidence_package',
    { p_revision_id: revisionId },
    context.token,
  )

  if (rpcRes.status >= 400 || !rpcRes.body) {
    return requestErrorResponse(404, 'not_found', 'Revision not found.')
  }

  const pkg = parseEvidencePackage(rpcRes.body)

  const stampRes = await postgrestSelect<
    Array<{
      signature_id: string
      signed_data: string
      response_b64: string
      authority_name: string | null
      authority_url: string | null
      gen_time: string | null
      serial: string | null
      signer: string | null
    }>
  >(
    'signature_timestamps',
    `select=signature_id,signed_data,response_b64,authority_name,authority_url,gen_time,serial,signer&revision_id=eq.${encodeURIComponent(revisionId)}&status=eq.stamped`,
    context.token,
  )

  if (stampRes.status >= 400 || !Array.isArray(stampRes.body)) {
    return requestErrorResponse(
      502,
      'upstream_error',
      'Could not read timestamps.',
    )
  }

  const [{ buildSignedBundle }, { ensureWorkspaceKey }, { signWithKey }] =
    await Promise.all([
      import('./signed-bundle'),
      import('./bundle-key.server'),
      import('./bundle-key'),
    ])

  const key = await ensureWorkspaceKey(pkg.revision.workspaceId)

  const bytes = await buildSignedBundle({
    evidence: pkg,
    timestamps: stampRes.body.map((row) => ({
      signatureId: row.signature_id,
      signedData: row.signed_data,
      responseB64: row.response_b64,
      authorityName: row.authority_name,
      authorityUrl: row.authority_url,
      genTime: row.gen_time,
      serial: row.serial,
      signer: row.signer,
    })),
    publicKeyPem: key.publicKeyPem,
    fingerprint: key.fingerprint,
    sign: (manifest) => signWithKey(key.privateKeyPem, manifest),
    generatedAt: new Date().toISOString(),
  })

  await insertReceipt({
    actorUserId: context.userId,
    workspaceId: pkg.revision.workspaceId,
    objectType: 'revision',
    objectId: pkg.revision.id,
    format: 'signed-bundle-zip',
    byteSize: bytes.byteLength,
  })

  return binaryExportResponse(
    bytes,
    'application/zip',
    `signed-bundle-${pkg.revision.id}.zip`,
  )
}

export async function handleRevisionPdf(
  request: Request,
  revisionId: string,
  deps: SessionAuthDeps,
): Promise<Response> {
  const auth = await resolveSessionAuth(request.headers, deps)

  if (!auth.ok)
    return requestErrorResponse(auth.status, auth.code, auth.message)
  const { context } = auth

  const rpcRes = await postgrestRpc<unknown>(
    'revision_evidence_package',
    { p_revision_id: revisionId },
    context.token,
  )

  if (rpcRes.status >= 400 || !rpcRes.body) {
    return requestErrorResponse(404, 'not_found', 'Revision not found.')
  }

  const pkg = parseEvidencePackage(rpcRes.body)

  const [logo, figures] = await Promise.all([
    import('#/lib/workspace-logo-routes').then(({ readWorkspaceLogoBytes }) =>
      readWorkspaceLogoBytes(context.workspaceId).catch(() => null),
    ),
    import('./record-figures').then(({ buildRecordFigures }) =>
      buildRecordFigures(pkg.blockSnapshot, context.token),
    ),
  ])

  const bytes = await renderRevisionPdf(pkg, { logo, figures })

  await insertReceipt({
    actorUserId: context.userId,
    workspaceId: pkg.revision.workspaceId,
    objectType: 'revision',
    objectId: pkg.revision.id,
    format: 'evidence-pdf',
    byteSize: bytes.byteLength,
  })

  return binaryExportResponse(
    bytes,
    'application/pdf',
    `evidence-${pkg.revision.id}.pdf`,
  )
}

interface ReportGenerationWire {
  id: string
  workspace_id: string
  report_id: string
  report_version: number
  output_checksum: string
  output_html: string | null
  generated_at: string
}

function isReportFormat(value: string): value is ReportFormat {
  return REPORT_FORMATS.some((format) => format === value)
}

export async function handleReportGenerationExport(
  request: Request,
  generationId: string,
  deps: SessionAuthDeps,
): Promise<Response> {
  const auth = await resolvePersonalAuth(request.headers, 'lab:read', deps)

  if (!auth.ok)
    return requestErrorResponse(auth.status, auth.code, auth.message)
  const { context } = auth

  const formatParam = new URL(request.url).searchParams.get('format') ?? 'docx'

  if (!isReportFormat(formatParam)) {
    return requestErrorResponse(
      400,
      'invalid_format',
      'Reports download as docx, pdf or html.',
    )
  }

  if (!z.uuid().safeParse(generationId).success) {
    return requestErrorResponse(404, 'not_found', 'Report not found.')
  }

  const generations = await postgrestSelect<ReportGenerationWire[]>(
    'report_generations',
    `id=eq.${generationId}&select=id,workspace_id,report_id,report_version,output_checksum,output_html,generated_at&limit=1`,
    context.token,
  )

  const generation = Array.isArray(generations.body)
    ? generations.body.at(0)
    : undefined

  if (generations.status >= 400 || !generation) {
    return requestErrorResponse(404, 'not_found', 'Report not found.')
  }

  const definitions = await postgrestSelect<
    Array<{ document_identifier: string }>
  >(
    'report_definitions',
    `id=eq.${generation.report_id}&select=document_identifier&limit=1`,
    context.token,
  )

  const identifier = Array.isArray(definitions.body)
    ? (definitions.body.at(0)?.document_identifier ?? 'report')
    : 'report'

  const html = generation.output_html ?? ''

  const document = parseReportHtml(html, {
    checksum: generation.output_checksum,
    generatedAt: generation.generated_at,
  })

  const bytes =
    formatParam === 'docx'
      ? await renderReportDocx(document)
      : formatParam === 'pdf'
        ? await renderReportPdf(document)
        : new TextEncoder().encode(html)

  await insertReceipt({
    actorUserId: context.userId,
    workspaceId: generation.workspace_id,
    objectType: 'report_generation',
    objectId: generation.id,
    format: formatParam,
    byteSize: bytes.byteLength,
  })

  return binaryExportResponse(
    bytes,
    REPORT_CONTENT_TYPES[formatParam],
    reportFileName(identifier, generation.report_version, formatParam),
  )
}
