import { z } from 'zod'

const authReplySchema = z.object({
  status: z.union([z.string(), z.number()]),
  body: z.object({ code: z.string() }).optional().catch(undefined),
  headers: z.instanceof(Headers).optional().catch(undefined),
})

export function authOutcome<Value>(returned: Value): string {
  const reply = authReplySchema.safeParse(returned)

  if (!reply.success) return 'ok'
  const { status, body, headers } = reply.data
  const location = headers?.get('location')

  if (location) {
    const redirectError = new URL(location, 'http://local').searchParams.get(
      'error',
    )

    return redirectError ? `error:${redirectError}` : 'ok'
  }

  if (body?.code !== undefined) return `error:${body.code}`

  if (status === 'FOUND' || status === 302) return 'ok'

  return `error:${String(status)}`
}
