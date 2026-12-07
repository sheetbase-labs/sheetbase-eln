import { z } from 'zod'

const REFUSAL = z
  .object({ error: z.object({ message: z.string().optional() }).optional() })
  .catch({})

const AUTHORIZED = z.object({
  fileRecordId: z.string(),
  uploadUrl: z.string(),
})

export class UploadError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UploadError'
  }
}

async function refusal(response: Response, fallback: string) {
  const body = REFUSAL.parse(await response.json().catch(() => null))

  return new UploadError(body.error?.message ?? fallback)
}

/**
 * Send one file to a project: ask for a place to put it, then put the bytes
 * there. Resolves to the new file record's id.
 */
export async function uploadProjectFile(
  projectId: string,
  file: File,
  failed: { authorize: string; upload: string },
): Promise<string> {
  const authorize = await fetch('/api/files/upload-authorize', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      projectId,
      displayName: file.name,
      mediaType: file.type || 'application/octet-stream',
      byteSize: file.size,
    }),
  })

  if (authorize.status >= 400) throw await refusal(authorize, failed.authorize)

  const meta = AUTHORIZED.parse(await authorize.json())

  const upload = await fetch(meta.uploadUrl, {
    method: 'PUT',
    headers: { 'content-type': file.type || 'application/octet-stream' },
    body: file,
  })

  if (upload.status >= 400) throw await refusal(upload, failed.upload)

  return meta.fileRecordId
}
