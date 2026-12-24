import { readFieldMeanings } from '#/lib/field-meaning'
import {
  JSONLD_CONTENT_TYPE,
  JSON_CONTENT_TYPE,
  recordAddress,
} from '#/lib/record-address'
import type { RecordDataFormat } from '#/lib/record-address'
import {
  buildRecordDocument,
  deletedRecordDocument,
} from '#/lib/record-document'
import type {
  RecordDocumentLink,
  RecordDocumentRow,
} from '#/lib/record-document'
import type { SessionAuthResult } from '#/lib/request-auth'

interface PostgrestAnswer<T> {
  status: number
  body: T | { error: unknown }
}

/** What the handler needs from the outside, so tests can stand in for it. */
export interface RecordAddressDeps {
  publicUrl: string
  authenticate: (headers: Headers) => Promise<SessionAuthResult>
  select: <T>(
    resource: string,
    query: string,
    token: string,
  ) => Promise<PostgrestAnswer<T>>
  rpc: <T>(
    name: string,
    args: { p_workspace_id: string },
    token: string,
  ) => Promise<PostgrestAnswer<T>>
}

interface RecordRow extends RecordDocumentRow {
  workspace_id: string
  deleted_at: string | null
}

function errorResponse(status: number, code: string, message: string) {
  return new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

/**
 * GET of a record's address by a tool that asked for data. Access is the
 * caller's own: the database hides what they may not read, and that looks
 * exactly like a record that does not exist, so an address tells an outsider
 * nothing.
 */
export async function answerRecordAddress(
  request: Request,
  recordId: string,
  format: RecordDataFormat,
  deps: RecordAddressDeps,
): Promise<Response> {
  const auth = await deps.authenticate(request.headers)

  if (!auth.ok) return errorResponse(auth.status, auth.code, auth.message)

  const { token } = auth.context
  const { publicUrl } = deps

  const found = await deps.select<RecordRow[]>(
    'records',
    `id=eq.${encodeURIComponent(recordId)}&select=id,workspace_id,identifier,title,kind,status,tags,custom_fields,created_at,updated_at,archived_at,deleted_at&limit=1`,
    token,
  )

  const row = Array.isArray(found.body) ? found.body.at(0) : undefined

  if (found.status >= 400 || !row) {
    return errorResponse(404, 'not_found', 'Record not found.')
  }

  const headers = {
    'content-type':
      format === 'jsonld' ? JSONLD_CONTENT_TYPE : JSON_CONTENT_TYPE,
    link: `<${recordAddress(publicUrl, row.id)}>; rel="canonical"`,
    vary: 'Accept, Authorization, Cookie',
    'cache-control': 'private, no-store',
  }

  if (row.deleted_at) {
    return new Response(
      JSON.stringify(deletedRecordDocument(publicUrl, row.id, row.deleted_at)),
      { status: 410, headers },
    )
  }

  const [linksRes, meaningsRes] = await Promise.all([
    deps.select<RecordDocumentLink[]>(
      'record_links',
      `source_record_id=eq.${encodeURIComponent(row.id)}&select=link_type,target_kind,target_identifier,target_record_id&order=created_at.asc`,
      token,
    ),
    deps.rpc<unknown[]>(
      'list_field_meanings',
      { p_workspace_id: row.workspace_id },
      token,
    ),
  ])

  // SAFETY: the reader validates every entry, so the cast only names the unvalidated list.
  const meanings = await readFieldMeanings(
    {
      rpc: async <T>() =>
        (meaningsRes.status < 400 ? meaningsRes.body : []) as T,
    },
    row.workspace_id,
  )

  const document = buildRecordDocument({
    publicUrl,
    format,
    record: row,
    links: Array.isArray(linksRes.body) ? linksRes.body : [],
    meanings,
  })

  return new Response(JSON.stringify(document, null, 2), {
    status: 200,
    headers,
  })
}
