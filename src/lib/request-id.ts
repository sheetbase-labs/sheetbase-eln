import { randomBytes } from 'node:crypto'

export const REQUEST_ID_HEADER = 'x-request-id'
const ID_PATTERN = /^[a-z0-9-]{1,128}$/i

export function resolveRequestId(headers: Headers): string {
  const incoming = headers.get(REQUEST_ID_HEADER)

  if (incoming && ID_PATTERN.test(incoming)) {
    return incoming
  }

  return randomBytes(16).toString('hex')
}

export function stampRequestId(
  response: Response,
  requestId: string,
): Response {
  response.headers.set(REQUEST_ID_HEADER, requestId)

  return response
}
