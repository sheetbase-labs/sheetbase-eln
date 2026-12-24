import { z } from 'zod'

import { PAYLOAD_SCHEMA_VERSION } from '../blocks'
import { getObjectStorage } from '../file-storage'
import type { ObjectStorage } from '../file-storage'
import { IMPORT_LIMITS } from '../import-parse'
import {
  auditEventsCsv,
  auditEventsPageSchema,
  auditEventsRpcArgs,
} from '../audit-history'
import type { AuditEventWire } from '../audit-history'
import { delimitedHeaderLine, delimitedRowLine } from '../export/delimited'
import { loadDatasetFields, pagedRows } from '../export/routes'
import {
  postgrestRpc,
  postgrestSelect,
  recordDataExportReceipt,
  requestErrorResponse,
  resolvePersonalAuth,
  resolveSessionAuth,
} from '../request-auth'
import type { SessionAuthContext, SessionAuthDeps } from '../request-auth'
import { buildElnArchive, safeName } from './eln-archive'
import type {
  ElnBlock,
  ElnDataset,
  ElnExperiment,
  ElnFile,
  ElnSignature,
} from './eln-archive'
import { ELN_EXPORT_MAX_EXPERIMENTS } from './limits'
import { ElnImportError, parseElnArchive } from './eln-import'
import type { ElnImportPlan, ImportedBlock } from './eln-import'
import { storeImportedFile } from './import-files'
import type { StoredImportFile } from './import-files'

export interface ElnRoutesIo {
  postgrestSelect: (
    resource: string,
    query: string,
    token: string,
  ) => Promise<{
    status: number
    body: readonly unknown[] | { error: unknown }
  }>
  postgrestRpc: (
    name: string,
    args: Parameters<typeof postgrestRpc>[1],
    token: string,
  ) => Promise<{ status: number; body: unknown }>
  recordDataExportReceipt: typeof recordDataExportReceipt
}

export const realElnRoutesIo: ElnRoutesIo = {
  postgrestSelect,
  postgrestRpc,
  recordDataExportReceipt,
}

export const ELN_EXPORT_FILE_BYTES = 256 * 1024 * 1024

export { ELN_EXPORT_MAX_EXPERIMENTS }

const DATASET_ROW_CAP = 100_000

class UpstreamError extends Error {}

export interface RecordWire {
  id: string
  workspace_id: string
  project_id: string | null
  identifier: string
  title: string
  kind: string
  status: string
  tags: string[]
  properties: unknown
  custom_fields: unknown
  created_at: string
}

interface BlockWire {
  id: string
  type: string
  payload: unknown
  payload_schema_version: number
  order: number
}

interface FileObjectWire {
  record_id: string
  storage_key: string
  display_name: string
  media_type: string
  byte_size: number | string
  status: string
}

interface SignatureWire {
  id: string
  revision_id: string
  signer_user_id: string
  signer_name: string | null
  signer_role: string
  signature_meaning: string
  auth_method: string
  revision_integrity_digest: string
  signed_at: string
}

export const RECORD_SELECT =
  'id,workspace_id,project_id,identifier,title,kind,status,tags,properties,custom_fields,created_at'

function rows<T>(body: readonly unknown[] | { error: unknown }): T[] {
  // SAFETY: PostgREST answers the row array the caller's T names; a non-array is an error body.
  return Array.isArray(body) ? (body as T[]) : []
}

async function select<T>(
  resource: string,
  query: string,
  token: string,
  io: ElnRoutesIo,
): Promise<T[]> {
  const res = await io.postgrestSelect(resource, query, token)

  if (res.status >= 400) throw new UpstreamError(`${resource} unavailable`)

  return rows<T>(res.body)
}

async function readAll(
  stream: ReadableStream<Uint8Array>,
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = []
  let total = 0
  const reader = stream.getReader()

  for (;;) {
    const { done, value } = await reader.read()

    if (done) break
    chunks.push(value)
    total += value.length
  }

  const out = new Uint8Array(total)
  let at = 0

  for (const chunk of chunks) {
    out.set(chunk, at)
    at += chunk.length
  }

  return out
}

async function auditCsvFor(
  recordId: string,
  token: string,
  io: ElnRoutesIo,
): Promise<string> {
  const events: AuditEventWire[] = []
  let beforeSequence: number | undefined

  for (;;) {
    const result = await io.postgrestRpc(
      'audit_events',
      auditEventsRpcArgs({ object: recordId, beforeSequence, limit: 200 }),
      token,
    )

    if (result.status >= 400) throw new UpstreamError('audit unavailable')
    const parsed = auditEventsPageSchema.safeParse(result.body)

    if (!parsed.success) throw new UpstreamError('invalid audit page')
    events.push(...parsed.data.events)
    const { hasMore, nextCursor } = parsed.data

    if (!hasMore) break

    if (
      nextCursor === null ||
      (beforeSequence !== undefined && nextCursor >= beforeSequence)
    ) {
      throw new UpstreamError('invalid audit cursor')
    }

    beforeSequence = nextCursor
  }

  return auditEventsCsv(events)
}

type DatasetRowsArgs =
  { p_dataset_id: string } | { p_dataset_version_id: string }

async function datasetCsv(
  datasetId: string,
  versionId: string | null,
  token: string,
  io: ElnRoutesIo,
): Promise<ElnDataset | null> {
  const dataset = (
    await select<{
      id: string
      name: string
      description: string | null
      display_id: string | null
      schema_version_id: string
    }>(
      'datasets',
      `id=eq.${encodeURIComponent(datasetId)}&select=id,name,description,display_id,schema_version_id&limit=1`,
      token,
      io,
    )
  ).at(0)

  if (!dataset) return null
  let schemaVersionId = dataset.schema_version_id
  let rpcName = 'query_dataset_rows'
  let rpcArgs: DatasetRowsArgs = { p_dataset_id: dataset.id }

  if (versionId) {
    const version = (
      await select<{ id: string; schema_version_id: string }>(
        'dataset_versions',
        `id=eq.${encodeURIComponent(versionId)}&dataset_id=eq.${dataset.id}&select=id,schema_version_id&limit=1`,
        token,
        io,
      )
    ).at(0)

    if (version) {
      schemaVersionId = version.schema_version_id
      rpcName = 'query_dataset_version_rows'
      rpcArgs = { p_dataset_version_id: version.id }
    }
  }

  const fields = await loadDatasetFields(token, schemaVersionId)
  const lines = [delimitedHeaderLine(fields, ',')]
  let count = 0

  for await (const row of pagedRows(rpcName, rpcArgs, token).rows) {
    if (count++ >= DATASET_ROW_CAP) break
    lines.push(delimitedRowLine(fields, row, ','))
  }

  return {
    id: dataset.id,
    displayId: dataset.display_id,
    name: dataset.name,
    description: dataset.description,
    csv: lines.join('\r\n') + '\r\n',
  }
}

const linkedDatasetPayloadSchema = z.object({
  targetKind: z.literal('dataset'),
  targetId: z.string(),
  datasetVersionId: z.string().optional(),
})

function citedDatasets(
  blocks: BlockWire[],
): Array<{ datasetId: string; versionId: string | null }> {
  const seen = new Map<string, string | null>()
  const uuid = z.uuid()

  for (const block of blocks) {
    if (block.type !== 'linked_record') continue
    const payload = linkedDatasetPayloadSchema.safeParse(block.payload)

    if (!payload.success) continue
    const id = uuid.safeParse(payload.data.targetId)

    if (!id.success) continue
    const version = uuid.safeParse(payload.data.datasetVersionId)

    if (!seen.has(id.data) || version.success) {
      seen.set(
        id.data,
        version.success ? version.data : (seen.get(id.data) ?? null),
      )
    }
  }

  return [...seen].map(([datasetId, versionId]) => ({ datasetId, versionId }))
}

export interface ExportBudget {
  remainingFileBytes: number
}

const fileBlockPayloadSchema = z.object({
  fileRecordId: z.string().optional(),
})

export async function collectExperiment(
  record: RecordWire,
  context: SessionAuthContext,
  storage: Pick<ObjectStorage, 'getStream'>,
  budget: ExportBudget,
  io: ElnRoutesIo,
): Promise<ElnExperiment> {
  const token = context.token

  const blocks = await select<BlockWire>(
    'blocks',
    `record_id=eq.${record.id}&select=id,type,payload,payload_schema_version,order&order=order.asc`,
    token,
    io,
  )

  const fileIds = [
    ...new Set(
      blocks
        .filter((b) => b.type === 'file')
        .map((b) => fileBlockPayloadSchema.safeParse(b.payload))
        .flatMap((parsed) => (parsed.success ? [parsed.data.fileRecordId] : []))
        .filter((id): id is string => z.uuid().safeParse(id).success),
    ),
  ]

  const files: ElnFile[] = []

  if (fileIds.length > 0) {
    const list = fileIds.join(',')

    const objects = await select<FileObjectWire>(
      'file_objects',
      `record_id=in.(${list})&select=record_id,storage_key,display_name,media_type,byte_size,status`,
      token,
      io,
    )

    const identifiers = new Map(
      (
        await select<{ id: string; identifier: string }>(
          'records',
          `id=in.(${list})&select=id,identifier`,
          token,
          io,
        )
      ).map((r) => [r.id, r.identifier]),
    )

    await objects.reduce(
      (previous, object) =>
        previous.then(async () => {
          const base = {
            fileRecordId: object.record_id,
            fileIdentifier:
              identifiers.get(object.record_id) ?? object.record_id,
            displayName: object.display_name,
            mediaType: object.media_type,
          }

          if (object.status !== 'active') {
            files.push({ ...base, bytes: null, missingReason: object.status })

            return
          }

          if (Number(object.byte_size) > budget.remainingFileBytes) {
            files.push({ ...base, bytes: null, missingReason: 'size_limit' })

            return
          }

          try {
            const { stream } = await storage.getStream(object.storage_key)
            const bytes = await readAll(stream)
            budget.remainingFileBytes -= bytes.length
            files.push({ ...base, bytes })
          } catch {
            files.push({ ...base, bytes: null, missingReason: 'missing' })
          }
        }),
      Promise.resolve(),
    )
  }

  const datasets: ElnDataset[] = (
    await Promise.all(
      citedDatasets(blocks).map((cited) =>
        datasetCsv(cited.datasetId, cited.versionId, token, io),
      ),
    )
  ).filter((dataset): dataset is ElnDataset => dataset !== null)

  const signatures = (
    await select<SignatureWire>(
      'signatures',
      `record_id=eq.${record.id}&order=signed_at.asc&select=id,revision_id,signer_user_id,signer_name,signer_role,signature_meaning,auth_method,revision_integrity_digest,signed_at`,
      token,
      io,
    )
  ).map((s): ElnSignature => ({
    id: s.id,
    revisionId: s.revision_id,
    signerUserId: s.signer_user_id,
    signerName: s.signer_name,
    signerRole: s.signer_role,
    signatureMeaning: s.signature_meaning,
    authMethod: s.auth_method,
    revisionIntegrityDigest: s.revision_integrity_digest,
    signedAt: s.signed_at,
  }))

  return {
    record: {
      id: record.id,
      identifier: record.identifier,
      title: record.title,
      kind: record.kind,
      status: record.status,
      tags: record.tags,
      createdAt: record.created_at,
      properties: record.properties,
      customFields: record.custom_fields,
    },
    blocks: blocks.map((b): ElnBlock => ({
      id: b.id,
      type: b.type,
      order: b.order,
      payloadSchemaVersion: b.payload_schema_version,
      payload: b.payload,
    })),
    files,
    datasets,
    signatures,
    auditCsv: await auditCsvFor(record.id, token, io),
  }
}

function archiveResponse(bytes: Uint8Array, name: string): Response {
  // SAFETY: `bytes` is a `Uint8Array`, which is a `BufferSource` and so a valid body; the generic `ArrayBufferLike` type parameter is the only mismatch.
  return new Response(bytes as BodyInit, {
    headers: {
      'content-type': 'application/vnd.eln+zip',
      'content-disposition': `attachment; filename="${safeName(name, 'export')}.eln"`,
      'cache-control': 'no-store',
    },
  })
}

async function receipts(
  context: SessionAuthContext,
  experiments: ElnExperiment[],
  workspaceId: string,
  byteSize: number,
  io: ElnRoutesIo,
): Promise<void> {
  await Promise.all(
    experiments.map((exp) =>
      io.recordDataExportReceipt({
        actorUserId: context.userId,
        workspaceId,
        objectType: 'record',
        objectId: exp.record.id,
        format: 'eln',
        byteSize,
      }),
    ),
  )
}

export async function handleRecordElnExport(
  request: Request,
  recordId: string,
  deps: SessionAuthDeps,
  storage: Pick<ObjectStorage, 'getStream'> = getObjectStorage(),
  io: ElnRoutesIo = realElnRoutesIo,
): Promise<Response> {
  const auth = await resolveSessionAuth(request.headers, deps)

  if (!auth.ok)
    return requestErrorResponse(auth.status, auth.code, auth.message)
  const { context } = auth

  if (!z.uuid().safeParse(recordId).success)
    return requestErrorResponse(404, 'not_found', 'Experiment not found.')

  try {
    const record = (
      await select<RecordWire>(
        'records',
        `id=eq.${recordId}&kind=eq.experiment&select=${RECORD_SELECT}&limit=1`,
        context.token,
        io,
      )
    ).at(0)

    if (!record)
      return requestErrorResponse(404, 'not_found', 'Experiment not found.')

    const experiment = await collectExperiment(
      record,
      context,
      storage,
      { remainingFileBytes: ELN_EXPORT_FILE_BYTES },
      io,
    )

    const name = `${record.identifier} ${record.title}`

    const { bytes } = await buildElnArchive({
      name,
      workspaceId: record.workspace_id,
      exportedAt: new Date().toISOString(),
      experiments: [experiment],
    })

    await receipts(context, [experiment], record.workspace_id, bytes.length, io)

    return archiveResponse(bytes, name)
  } catch (error) {
    if (!(error instanceof UpstreamError)) throw error

    return requestErrorResponse(502, 'upstream_error', 'Export is unavailable.')
  }
}

export interface ProjectArchive {
  name: string
  bytes: Uint8Array
  experimentCount: number
}

/**
 * Builds a project's .eln archive as the person behind `context`. With a
 * `limit` it refuses a project with more experiments than that (the
 * download route); without one it takes them all (the background export).
 * `onProgress` hears the count done after each experiment and may stop the
 * export by returning false.
 */
export async function buildProjectArchive(input: {
  projectId: string
  context: SessionAuthContext
  storage: Pick<ObjectStorage, 'getStream'>
  io: ElnRoutesIo
  limit?: number
  token?: () => Promise<string>
  onProgress?: (done: number, total: number) => Promise<boolean>
}): Promise<ProjectArchive | 'not_found' | 'too_many' | 'stopped'> {
  const { projectId, context, storage, io } = input

  const project = (
    await select<{
      id: string
      workspace_id: string
      key: string
      title: string
      status: string
    }>(
      'projects',
      `id=eq.${projectId}&select=id,workspace_id,key,title,status&limit=1`,
      context.token,
      io,
    )
  ).at(0)

  if (!project) return 'not_found'

  const cap = input.limit === undefined ? '' : `&limit=${input.limit + 1}`

  const records = await select<RecordWire>(
    'records',
    `project_id=eq.${projectId}&kind=eq.experiment&archived_at=is.null&order=identifier.asc${cap}&select=${RECORD_SELECT}`,
    context.token,
    io,
  )

  if (input.limit !== undefined && records.length > input.limit)
    return 'too_many'

  const budget = { remainingFileBytes: ELN_EXPORT_FILE_BYTES }
  const experiments: ElnExperiment[] = []

  // One experiment at a time keeps memory and the file budget bounded.
  const collectFrom = async (index: number): Promise<boolean> => {
    const record = records.at(index)

    if (!record) return true

    const current = input.token
      ? { ...context, token: await input.token() }
      : context

    experiments.push(
      await collectExperiment(record, current, storage, budget, io),
    )

    if (
      input.onProgress &&
      !(await input.onProgress(experiments.length, records.length))
    )
      return false

    return collectFrom(index + 1)
  }

  if (!(await collectFrom(0))) return 'stopped'

  const name = `${project.key} ${project.title}`

  const { bytes } = await buildElnArchive({
    name,
    project: {
      id: project.id,
      key: project.key,
      title: project.title,
      status: project.status,
    },
    workspaceId: project.workspace_id,
    exportedAt: new Date().toISOString(),
    experiments,
  })

  await receipts(context, experiments, project.workspace_id, bytes.length, io)

  return { name, bytes, experimentCount: experiments.length }
}

export async function handleProjectElnExport(
  request: Request,
  projectId: string,
  deps: SessionAuthDeps,
  storage: Pick<ObjectStorage, 'getStream'> = getObjectStorage(),
  io: ElnRoutesIo = realElnRoutesIo,
): Promise<Response> {
  const auth = await resolveSessionAuth(request.headers, deps)

  if (!auth.ok)
    return requestErrorResponse(auth.status, auth.code, auth.message)
  const { context } = auth

  if (!z.uuid().safeParse(projectId).success)
    return requestErrorResponse(404, 'not_found', 'Project not found.')

  try {
    const built = await buildProjectArchive({
      projectId,
      context,
      storage,
      io,
      limit: ELN_EXPORT_MAX_EXPERIMENTS,
    })

    if (built === 'not_found')
      return requestErrorResponse(404, 'not_found', 'Project not found.')

    if (built === 'too_many' || built === 'stopped') {
      return requestErrorResponse(
        413,
        'too_many_experiments',
        `A project archive holds at most ${ELN_EXPORT_MAX_EXPERIMENTS} experiments here; a bigger one is exported in the background.`,
      )
    }

    return archiveResponse(built.bytes, built.name)
  } catch (error) {
    if (!(error instanceof UpstreamError)) throw error

    return requestErrorResponse(502, 'upstream_error', 'Export is unavailable.')
  }
}

interface BodyBlock {
  type: 'rich_text' | 'file'
  payload: unknown
  payload_schema_version: number
  order: number
}

const createRecordReplySchema = z.object({
  record: z
    .object({ id: z.string(), identifier: z.string(), title: z.string() })
    .optional(),
})

export async function storedArchive(
  fileRecordId: string,
  token: string,
  storage: Pick<ObjectStorage, 'getStream'>,
  io: ElnRoutesIo,
): Promise<Uint8Array | 'not_found' | 'too_large'> {
  const objects = await select<FileObjectWire>(
    'file_objects',
    `record_id=eq.${fileRecordId}&status=eq.active&select=record_id,storage_key,display_name,media_type,byte_size,status&order=version.desc&limit=1`,
    token,
    io,
  )

  const object = objects.at(0)

  if (!object) return 'not_found'

  if (Number(object.byte_size) > IMPORT_LIMITS.bytes) return 'too_large'

  try {
    const { stream } = await storage.getStream(object.storage_key)

    return await readAll(stream)
  } catch {
    return 'not_found'
  }
}

export async function handleElnImport(
  request: Request,
  deps: SessionAuthDeps,
  io: ElnRoutesIo = realElnRoutesIo,
  storage: ObjectStorage = getObjectStorage(),
): Promise<Response> {
  if (request.method !== 'POST')
    return requestErrorResponse(405, 'method_not_allowed', 'Use POST.')

  const auth = await resolvePersonalAuth(
    request.headers,
    'projects:write',
    deps,
  )

  if (!auth.ok)
    return requestErrorResponse(auth.status, auth.code, auth.message)
  const { context } = auth

  const projectId = new URL(request.url).searchParams.get('projectId') ?? ''

  if (!z.uuid().safeParse(projectId).success)
    return requestErrorResponse(
      400,
      'invalid_project',
      'projectId is required.',
    )

  const fileRecordId = new URL(request.url).searchParams.get('fileRecordId')

  const declared = Number(request.headers.get('content-length') ?? 0)

  if (declared > IMPORT_LIMITS.bytes)
    return requestErrorResponse(413, 'too_large', 'The archive is too large.')
  let body: Uint8Array = new Uint8Array(await request.arrayBuffer())

  // An archive already stored as a file can be named instead of sent, so the
  // assistant, MCP and scripts do not push 64 MiB through a tool call.
  if (body.length === 0 && fileRecordId) {
    if (!z.uuid().safeParse(fileRecordId).success)
      return requestErrorResponse(
        400,
        'invalid_file',
        'fileRecordId is not a file id.',
      )

    try {
      const stored = await storedArchive(
        fileRecordId,
        context.token,
        storage,
        io,
      )

      if (stored === 'not_found')
        return requestErrorResponse(404, 'not_found', 'File not found.')

      if (stored === 'too_large')
        return requestErrorResponse(
          413,
          'too_large',
          'The archive is too large.',
        )
      body = stored
    } catch (error) {
      if (!(error instanceof UpstreamError)) throw error

      return requestErrorResponse(
        502,
        'upstream_error',
        'Import is unavailable.',
      )
    }
  }

  if (body.length === 0)
    return requestErrorResponse(
      400,
      'empty_body',
      'Send the .eln file as the request body, or name it with fileRecordId.',
    )

  if (body.length > IMPORT_LIMITS.bytes)
    return requestErrorResponse(413, 'too_large', 'The archive is too large.')

  let plan

  try {
    plan = parseElnArchive(body)
  } catch (error) {
    if (error instanceof ElnImportError)
      return requestErrorResponse(400, 'invalid_archive', error.message)
    throw error
  }

  try {
    const projects = await select<{ id: string }>(
      'projects',
      `id=eq.${projectId}&select=id&limit=1`,
      context.token,
      io,
    )

    if (projects.length === 0)
      return requestErrorResponse(404, 'not_found', 'Project not found.')
  } catch (error) {
    if (!(error instanceof UpstreamError)) throw error

    return requestErrorResponse(502, 'upstream_error', 'Export is unavailable.')
  }

  const outcome = await importElnPlan(
    plan,
    projectId,
    context,
    request,
    io,
    storage,
  )

  if (!outcome.ok)
    return Response.json(
      {
        error: { code: 'import_failed', message: outcome.message },
        created: outcome.created.map(publicCreated),
        warnings: outcome.warnings,
      },
      { status: outcome.status },
    )

  return Response.json(
    {
      importId: outcome.importId,
      created: outcome.created.map(publicCreated),
      warnings: outcome.warnings,
    },
    { status: 201 },
  )
}

const publicCreated = (c: ElnImportCreated) => ({
  id: c.id,
  identifier: c.identifier,
  title: c.title,
  files: c.files,
})

export interface ElnImportCreated {
  id: string
  identifier: string
  title: string
  files: number
  /** The experiment's ID in the system it came from, when the archive gave one. */
  sourceIdentifier: string | null
}

export type ElnImportOutcome =
  | {
      ok: true
      importId: string | undefined
      created: ElnImportCreated[]
      warnings: string[]
    }
  | {
      ok: false
      status: number
      message: string
      created: ElnImportCreated[]
      warnings: string[]
    }

/**
 * Bring an archive's experiments into a project as drafts, as `context`'s
 * person: the import route and the lab move runner both go through here.
 */
export async function importElnPlan(
  plan: ElnImportPlan,
  projectId: string,
  context: SessionAuthContext,
  request: Request,
  io: ElnRoutesIo = realElnRoutesIo,
  storage: ObjectStorage = getObjectStorage(),
): Promise<ElnImportOutcome> {
  const created: ElnImportCreated[] = []

  const warnings = [...plan.warnings]

  for (const exp of plan.experiments) {
    const provenance = `Imported from a .eln archive${exp.sourceIdentifier ? ` (original identifier ${exp.sourceIdentifier})` : ''}.`

    const stored = new Map<number, StoredImportFile>()

    const outcomes = await Promise.all(
      exp.files.map((file) =>
        storeImportedFile(file, projectId, context, request, io, storage),
      ),
    )

    exp.files.forEach((file, index) => {
      const outcome = outcomes[index]

      if (outcome.ok) stored.set(file.key, outcome.file)
      else
        warnings.push(
          `${exp.title}: "${file.name}" was not imported (${outcome.reason}).`,
        )
    })

    const kept = exp.blocks.flatMap((block: ImportedBlock): BodyBlock[] => {
      if (block.type === 'rich_text') return [block]
      const file = stored.get(block.fileKey)

      return file
        ? [
            {
              type: 'file' as const,
              payload: file,
              payload_schema_version: PAYLOAD_SCHEMA_VERSION,
              order: block.order,
            },
          ]
        : []
    })

    const blocks = [
      ...kept.map((block, index) => ({ ...block, order: index + 1 })),
      {
        type: 'rich_text',
        payload: {
          doc: {
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: provenance }],
              },
            ],
          },
        },
        payload_schema_version: PAYLOAD_SCHEMA_VERSION,
        order: kept.length + 1,
      },
    ]

    const result = await io.postgrestRpc(
      'create_record_with_blocks',
      {
        p_project_id: projectId,
        p_kind: 'experiment',
        p_title: exp.title,
        p_status: 'draft',
        p_tags: exp.tags,
        // SAFETY: archive block payloads are JSON, and the provenance block is JSON.
        p_blocks: blocks as z.core.util.JSONType,
        p_properties: {},
      },
      context.token,
    )

    const createdRecord = createRecordReplySchema.safeParse(result.body)
    const record = createdRecord.success ? createdRecord.data.record : undefined

    if (result.status >= 400 || !record) {
      return {
        ok: false,
        status: result.status >= 500 ? 502 : 422,
        message: `Could not create "${exp.title}". ${created.length} experiment(s) were created before the failure.`,
        created,
        warnings,
      }
    }

    created.push({
      id: record.id,
      identifier: record.identifier,
      title: record.title,
      files: stored.size,
      sourceIdentifier: exp.sourceIdentifier,
    })
  }

  const reported = await io.postgrestRpc(
    'record_eln_import',
    {
      p_project_id: projectId,
      p_experiment_ids: created.map((c) => c.id),
      p_file_count: created.reduce((sum, c) => sum + c.files, 0),
      p_warning_count: warnings.length,
    },
    context.token,
  )

  const importId = z.object({ importId: z.string() }).safeParse(reported.body)
    .data?.importId

  return { ok: true, importId, created, warnings }
}
