import { z } from 'zod'

import { safeName } from '#/lib/eln/eln-archive'
import { getObjectStorage } from '#/lib/file-storage'
import type { ObjectStorage } from '#/lib/file-storage'
import {
  postgrestRpc,
  postgrestSelect,
  requestErrorResponse,
  resolveSessionAuth,
} from '#/lib/request-auth'
import type { SessionAuthDeps } from '#/lib/request-auth'

const fileReply = z.object({
  key: z.string(),
  name: z.string(),
  projectId: z.string().uuid().nullable(),
})

export interface ExportFileIo {
  rpc: (
    name: string,
    args: { p_task_id: string },
    token: string,
  ) => Promise<{ status: number; body: unknown }>
  select: (
    resource: string,
    query: string,
    token: string,
  ) => Promise<{ status: number; body: unknown }>
}

const realIo: ExportFileIo = {
  rpc: (name, args, token) => postgrestRpc(name, args, token),
  select: (resource, query, token) => postgrestSelect(resource, query, token),
}

const NOT_FOUND = 'File not found.'

/**
 * Downloads a finished background export, for the person who started it and
 * only while they can still see the project's experiments: someone who has
 * lost access since asking gets nothing, though the file is still kept.
 */
export async function handleBackgroundExportFile(
  request: Request,
  taskId: string,
  deps: SessionAuthDeps,
  storage: Pick<ObjectStorage, 'getStream'> = getObjectStorage(),
  io: ExportFileIo = realIo,
): Promise<Response> {
  const auth = await resolveSessionAuth(request.headers, deps)

  if (!auth.ok)
    return requestErrorResponse(auth.status, auth.code, auth.message)

  if (!z.uuid().safeParse(taskId).success)
    return requestErrorResponse(404, 'not_found', NOT_FOUND)

  const found = await io.rpc(
    'background_export_file',
    { p_task_id: taskId },
    auth.context.token,
  )

  const parsed = fileReply.safeParse(found.body)

  if (found.status >= 400 || !parsed.success || !parsed.data.projectId)
    return requestErrorResponse(404, 'not_found', NOT_FOUND)

  const visible = await io.select(
    'records',
    `project_id=eq.${parsed.data.projectId}&kind=eq.experiment&archived_at=is.null&select=id&limit=1`,
    auth.context.token,
  )

  if (
    visible.status >= 400 ||
    !Array.isArray(visible.body) ||
    visible.body.length === 0
  )
    return requestErrorResponse(404, 'not_found', NOT_FOUND)

  try {
    const { stream, byteSize } = await storage.getStream(parsed.data.key)

    return new Response(stream, {
      headers: {
        'content-type': 'application/vnd.eln+zip',
        'content-length': String(byteSize),
        'content-disposition': `attachment; filename="${safeName(parsed.data.name, 'export')}.eln"`,
        'cache-control': 'no-store',
      },
    })
  } catch {
    return requestErrorResponse(404, 'not_found', 'The file is no longer kept.')
  }
}
