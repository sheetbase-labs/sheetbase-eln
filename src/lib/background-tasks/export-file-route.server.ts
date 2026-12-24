import { z } from 'zod'

import { safeName } from '#/lib/eln/eln-archive'
import { getObjectStorage } from '#/lib/file-storage'
import type { ObjectStorage } from '#/lib/file-storage'
import {
  postgrestRpc,
  requestErrorResponse,
  resolveSessionAuth,
} from '#/lib/request-auth'
import type { SessionAuthDeps } from '#/lib/request-auth'

const fileReply = z.object({ key: z.string(), name: z.string() })

/** Downloads a finished background export, for the person who started it. */
export async function handleBackgroundExportFile(
  request: Request,
  taskId: string,
  deps: SessionAuthDeps,
  storage: Pick<ObjectStorage, 'getStream'> = getObjectStorage(),
): Promise<Response> {
  const auth = await resolveSessionAuth(request.headers, deps)

  if (!auth.ok)
    return requestErrorResponse(auth.status, auth.code, auth.message)

  if (!z.uuid().safeParse(taskId).success)
    return requestErrorResponse(404, 'not_found', 'File not found.')

  const found = await postgrestRpc(
    'background_export_file',
    { p_task_id: taskId },
    auth.context.token,
  )

  const parsed = fileReply.safeParse(found.body)

  if (found.status >= 400 || !parsed.success)
    return requestErrorResponse(404, 'not_found', 'File not found.')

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
