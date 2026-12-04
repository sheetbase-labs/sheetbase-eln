import { z } from 'zod'

const authReplySchema = z.object({
  status: z.union([z.string(), z.number()]),
  body: z.object({ code: z.string() }).optional().catch(undefined),
  headers: z.instanceof(Headers).optional().catch(undefined),
})

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- This function is the boundary that decodes the framework's untyped hook return value, so the raw value has to arrive here.
export function authOutcome(returned: unknown): string {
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
