import { metrics } from './metrics'
import { resolveRequestId, stampRequestId } from './request-id'
import { stampSecurityHeaders } from './security-headers'

export interface MetricsEndpointDeps {
  token?: string
  environment: 'development' | 'test' | 'staging' | 'production'
}

function metricsResponse(
  request: Request,
  status: number,
  body: string,
): Response {
  const requestId = resolveRequestId(request.headers)

  return stampSecurityHeaders(
    stampRequestId(
      new Response(body, {
        status,
        headers:
          status === 200
            ? { 'content-type': 'text/plain; version=0.0.4; charset=utf-8' }
            : undefined,
      }),
      requestId,
    ),
  )
}

function bearerToken(request: Request): string | null {
  const header = request.headers.get('authorization')

  if (!header?.startsWith('Bearer ')) return null

  return header.slice('Bearer '.length)
}

export async function handleMetricsRequest(
  request: Request,
  deps: MetricsEndpointDeps,
): Promise<Response> {
  const deployed =
    deps.environment === 'staging' || deps.environment === 'production'

  if (deployed && !deps.token) {
    return metricsResponse(request, 404, 'not found\n')
  }

  if (deps.token) {
    const provided = bearerToken(request)

    if (
      provided === null ||
      provided.length !== deps.token.length ||
      !timingSafeEqual(provided, deps.token)
    ) {
      return metricsResponse(request, 401, 'unauthenticated\n')
    }
  }

  return metricsResponse(request, 200, metrics.render())
}

function timingSafeEqual(provided: string, expected: string): boolean {
  let mismatch = 0

  for (let i = 0; i < expected.length; i += 1) {
    mismatch |= provided.charCodeAt(i) ^ expected.charCodeAt(i)
  }

  return mismatch === 0
}
