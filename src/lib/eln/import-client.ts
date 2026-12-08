import { z } from 'zod'

export const ELN_IMPORT_MAX_BYTES = 64 * 1024 * 1024

const importReply = z.object({
  importId: z.string().optional(),
  created: z.array(
    z.object({
      id: z.string(),
      identifier: z.string(),
      title: z.string(),
      files: z.number().default(0),
    }),
  ),
  warnings: z.array(z.string()).default([]),
})

export type ElnImportReply = z.infer<typeof importReply>

export class ElnImportClientError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ElnImportClientError'
  }
}

export function validateElnFile(
  file: Pick<File, 'name' | 'size'>,
): { ok: true } | { ok: false; reason: 'not_eln' | 'too_large' } {
  if (!/\.eln$/i.test(file.name)) return { ok: false, reason: 'not_eln' }

  if (file.size > ELN_IMPORT_MAX_BYTES)
    return { ok: false, reason: 'too_large' }

  return { ok: true }
}

export async function importElnArchive(
  projectId: string,
  file: Blob,
  fallbackMessage: string,
): Promise<ElnImportReply> {
  const response = await fetch(
    `/api/import/eln?projectId=${encodeURIComponent(projectId)}`,
    {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/octet-stream' },
      body: file,
    },
  )

  const body: unknown = await response.json().catch(() => null)

  if (!response.ok) {
    const failure = z
      .object({ error: z.object({ message: z.string() }) })
      .safeParse(body)

    throw new ElnImportClientError(
      failure.success ? failure.data.error.message : fallbackMessage,
    )
  }

  return importReply.parse(body)
}
