import { z } from 'zod'

import { env } from '#/env.server'
import {
  WOPI_TOKEN_TTL_SECONDS,
  editableExtension,
  editorActionUrl,
  editorFormAction,
  fetchDiscovery,
  officeEditorConfig,
  signWopiToken,
} from '#/lib/office-editor'
import type { OfficeEditorConfig } from '#/lib/office-editor'
import {
  postgrestSelect,
  requestErrorResponse,
  resolveSessionAuth,
} from '#/lib/request-auth'
import type { SessionAuthDeps } from '#/lib/request-auth'

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const editorSessionRequest = z.object({
  fileRecordId: z.string().regex(UUID_PATTERN),
  recordId: z.string().regex(UUID_PATTERN).optional().catch(undefined),
  mode: z.literal('view').optional().catch(undefined),
})

export interface EditorSessionDeps {
  config: OfficeEditorConfig | null
  secret: string
  discovery?: (editorUrl: string) => Promise<string>
  select?: typeof postgrestSelect
}

export const realEditorSessionDeps = (): EditorSessionDeps => ({
  config: officeEditorConfig(env),
  secret: env.PGRST_JWT_SECRET,
})

function ok<Body extends z.core.util.JSONType>(body: Body): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
    },
  })
}

export async function handleEditorStatus(
  request: Request,
  auth: SessionAuthDeps,
  deps: EditorSessionDeps = realEditorSessionDeps(),
): Promise<Response> {
  const session = await resolveSessionAuth(request.headers, auth)

  if (!session.ok) {
    return requestErrorResponse(session.status, session.code, session.message)
  }

  if (!deps.config) return ok({ enabled: false })

  if (new URL(request.url).searchParams.get('check') !== '1') {
    return ok({ enabled: true })
  }

  let reachable = true

  try {
    await (deps.discovery ?? fetchDiscovery)(deps.config.editorUrl)
  } catch {
    reachable = false
  }

  return ok({
    enabled: true,
    reachable,
    editorOrigin: new URL(deps.config.editorUrl).origin,
  })
}

interface RecordLockRow {
  locked_at: string | null
  archived_at: string | null
  deleted_at?: string | null
}

export interface FileEditability {
  editable: boolean
  lockedReason: 'signed' | 'archived' | null
}

function lockReasonFor(
  rows: readonly RecordLockRow[],
): 'signed' | 'archived' | 'deleted' | null {
  if (rows.some((row) => Boolean(row.locked_at))) return 'signed'

  if (rows.some((row) => Boolean(row.archived_at))) return 'archived'

  if (rows.some((row) => Boolean(row.deleted_at))) return 'deleted'

  return null
}

export async function checkFileEditability(
  fileRecordId: string,
  hostRecordId: string | undefined,
  token: string,
  select: typeof postgrestSelect = postgrestSelect,
): Promise<FileEditability> {
  const encodedFileId = encodeURIComponent(fileRecordId)

  const [ownRes, blocksRes, linksRes] = await Promise.all([
    select<RecordLockRow[]>(
      'records',
      `id=eq.${encodedFileId}&select=locked_at,archived_at,deleted_at`,
      token,
    ),
    select<{ record_id?: string }[]>(
      'blocks',
      `type=eq.file&payload->>fileRecordId=eq.${encodedFileId}&select=record_id`,
      token,
    ),
    select<{ source_record_id?: string }[]>(
      'record_links',
      `target_record_id=eq.${encodedFileId}&select=source_record_id`,
      token,
    ),
  ])

  if (
    ownRes.status >= 400 ||
    !Array.isArray(ownRes.body) ||
    ownRes.body.length === 0 ||
    blocksRes.status >= 400 ||
    !Array.isArray(blocksRes.body) ||
    linksRes.status >= 400 ||
    !Array.isArray(linksRes.body)
  ) {
    return { editable: false, lockedReason: null }
  }

  const ownReason = lockReasonFor(ownRes.body)

  if (ownReason) {
    return {
      editable: false,
      lockedReason: ownReason === 'deleted' ? 'archived' : ownReason,
    }
  }

  const refIds = new Set<string>()

  if (hostRecordId) refIds.add(hostRecordId)

  for (const row of blocksRes.body) {
    if (row.record_id) refIds.add(row.record_id)
  }

  for (const row of linksRes.body) {
    if (row.source_record_id) refIds.add(row.source_record_id)
  }

  refIds.delete(fileRecordId)

  if (refIds.size === 0) return { editable: true, lockedReason: null }

  const idList = [...refIds].map((id) => encodeURIComponent(id)).join(',')

  const refRes = await select<RecordLockRow[]>(
    'records',
    `id=in.(${idList})&select=locked_at,archived_at,deleted_at`,
    token,
  )

  if (refRes.status >= 400 || !Array.isArray(refRes.body)) {
    return { editable: false, lockedReason: null }
  }

  const refReason = lockReasonFor(refRes.body)

  if (refReason) {
    return {
      editable: false,
      lockedReason: refReason === 'deleted' ? 'archived' : refReason,
    }
  }

  return { editable: true, lockedReason: null }
}

interface FileInfo {
  display_name: string
  version: number
  status: string
}

export async function handleEditorSession(
  request: Request,
  auth: SessionAuthDeps,
  deps: EditorSessionDeps = realEditorSessionDeps(),
): Promise<Response> {
  if (request.method !== 'POST') {
    return requestErrorResponse(405, 'method_not_allowed', 'Use POST.')
  }

  const session = await resolveSessionAuth(request.headers, auth)

  if (!session.ok) {
    return requestErrorResponse(session.status, session.code, session.message)
  }

  const { context } = session

  if (!deps.config) {
    return requestErrorResponse(
      404,
      'editor_off',
      'The browser editor is not set up for this workspace.',
    )
  }

  let rawBody: unknown

  try {
    rawBody = await request.json()
  } catch {
    return requestErrorResponse(400, 'invalid_body', 'Body must be JSON.')
  }

  const parsed = editorSessionRequest.safeParse(rawBody)

  if (!parsed.success) {
    return requestErrorResponse(
      400,
      'invalid_body',
      'fileRecordId is required.',
    )
  }

  const body = parsed.data
  const recordId = body.recordId
  const wantView = body.mode === 'view'
  const select = deps.select ?? postgrestSelect

  const fileRes = await select<FileInfo[]>(
    'file_objects',
    `record_id=eq.${body.fileRecordId}&select=display_name,version,status&order=version.desc&limit=1`,
    context.token,
  )

  const file = Array.isArray(fileRes.body) ? fileRes.body.at(0) : undefined

  if (fileRes.status >= 400 || !file) {
    return requestErrorResponse(404, 'not_found', 'File not found.')
  }

  if (file.status !== 'active') {
    return requestErrorResponse(409, 'not_available', `File is ${file.status}.`)
  }

  const ext = editableExtension(file.display_name)

  if (!ext) {
    return requestErrorResponse(
      415,
      'not_editable',
      'The browser editor opens Word, Excel, PowerPoint and OpenDocument files.',
    )
  }

  let canWrite = !wantView
  let lockedReason: 'signed' | 'archived' | null = null

  if (recordId) {
    const blockRes = await select<{ id: string }[]>(
      'blocks',
      `record_id=eq.${recordId}&type=eq.file&payload->>fileRecordId=eq.${body.fileRecordId}&select=id&limit=1`,
      context.token,
    )

    if (!Array.isArray(blockRes.body) || blockRes.body.length === 0) {
      return requestErrorResponse(
        404,
        'not_in_record',
        'That file is not in this experiment.',
      )
    }

    const recRes = await select<{ id: string }[]>(
      'records',
      `id=eq.${recordId}&select=id`,
      context.token,
    )

    const rec = Array.isArray(recRes.body) ? recRes.body.at(0) : undefined

    if (!rec) return requestErrorResponse(404, 'not_found', 'Record not found.')
  }

  const editability = await checkFileEditability(
    body.fileRecordId,
    recordId,
    context.token,
    select,
  )

  lockedReason = editability.lockedReason

  if (!editability.editable) canWrite = false

  let urlsrc: string | null

  try {
    const xml = await (deps.discovery ?? fetchDiscovery)(deps.config.editorUrl)
    urlsrc =
      (canWrite ? editorActionUrl(xml, ext, 'edit') : null) ??
      editorActionUrl(xml, ext, 'view') ??
      editorActionUrl(xml, ext, 'edit')
  } catch {
    return requestErrorResponse(
      502,
      'editor_unreachable',
      'The browser editor did not answer. Check that it is running.',
    )
  }

  if (!urlsrc) {
    return requestErrorResponse(
      415,
      'not_editable',
      'The editor does not open this kind of file.',
    )
  }

  const accessToken = await signWopiToken(deps.secret, {
    fileRecordId: body.fileRecordId,
    userId: context.userId,
    userName: context.userId,
    workspaceId: context.workspaceId,
    sessionId: context.sessionId,
    canWrite,
    hostRecordId: recordId,
  })

  const wopiSrc = `${deps.config.wopiHostUrl}/api/wopi/files/${body.fileRecordId}`

  return ok({
    actionUrl: editorFormAction(urlsrc, wopiSrc),
    accessToken,
    accessTokenTtl: Date.now() + WOPI_TOKEN_TTL_SECONDS * 1000,
    editorOrigin: new URL(deps.config.editorUrl).origin,
    canEdit: canWrite,
    lockedReason,
    fileName: file.display_name,
    version: file.version,
  })
}
