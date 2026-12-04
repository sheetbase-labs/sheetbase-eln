import { z } from 'zod'

import { annotateRequest, setRequestLevel } from './request-log'

const MAX_BODY_BYTES = 8 * 1024

const jsonObject = z.record(z.string(), z.json())

interface FailureReason {
  code?: string
  message?: string
}

const failureMessage = z.string()

export function annotateSummary(request: Request, response: Response): void {
  if (process.env.NODE_ENV !== 'production') return
  const { pathname } = new URL(request.url)
  annotateRequest({
    message: `${request.method} ${pathname} ${response.status}`,
  })
}

export async function annotateFailure(response: Response): Promise<void> {
  if (response.status < 400) return

  setRequestLevel(response.status >= 500 ? 'error' : 'warn')

  if (!(response.headers.get('content-type') ?? '').includes('json')) return
  const length = Number(response.headers.get('content-length') ?? '0')

  if (Number.isFinite(length) && length > MAX_BODY_BYTES) return

  try {
    const text = await response.clone().text()

    if (text.length > MAX_BODY_BYTES) return
    const body = z.json().safeParse(JSON.parse(text))

    if (!body.success) return
    const reason = readReason(body.data)

    if (reason) annotateRequest({ failure: reason })
  } catch {
    // Not JSON, or the body was already consumed: the status line is enough.
  }
}

function sourceOf(
  record: z.infer<typeof jsonObject>,
): z.infer<typeof jsonObject> {
  return jsonObject.safeParse(record.error).data ?? record
}

function readReason(body: z.core.util.JSONType): FailureReason | null {
  const record = jsonObject.safeParse(body)

  if (!record.success) return null
  const source = sourceOf(record.data)
  const code = failureMessage.safeParse(source.code).data

  const message =
    failureMessage.safeParse(source.message).data ??
    failureMessage.safeParse(record.data.error).data

  if (!code && !message) return null

  return { code, message: message?.slice(0, 300) }
}
