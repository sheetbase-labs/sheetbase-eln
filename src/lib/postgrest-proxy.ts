import { createHash } from 'node:crypto'

import { z } from 'zod'

import {
  categorisePostgrestError,
  categoriseProxyError,
  errorEnvelope,
} from './errors'
import type { ProxyErrorCode } from './errors'
import { logger } from './logger'
import { annotateRequest } from './request-log'
import { metrics, DATASET_RPC_OPERATIONS } from './metrics'
import type { HttpRoute } from './metrics'
import type { RateLimiter } from './rate-limit'
import {
  RATE_LIMIT_SCOPE_DB,
  createRateLimiter,
  defaultRateLimitOptions,
  sessionRateLimitOptions,
} from './rate-limit'
import {
  buildUpstreamUrl,
  InvalidPostgrestQueryError,
  isValidScientificMutationQuery,
  parseProxyPath,
} from './postgrest-path'
import type { ProxyPath } from './postgrest-path'
import {
  REQUEST_ID_HEADER,
  resolveRequestId,
  stampRequestId,
} from './request-id'
import { ExternalTokenError, readBearerToken } from './external-token'
import { PLUGIN_WARNINGS_HEADER } from './plugin-warnings-header'
import type {
  WriteGuardInput,
  WriteGuardResult,
} from './extensions/record-hooks.server'

export interface ProxyDeps {
  getSession: (headers: Headers) => Promise<{
    user: { id: string }
    session: { id: string }
  } | null>
  getWorkspaceForUser: (userId: string) => Promise<{ id: string } | null>
  mintToken: (input: {
    userId: string
    workspaceId: string
    sessionId: string
    clientId?: string | null
  }) => Promise<string>

  resolveExternalToken?: (
    token: string,
    method: string,
    path: ProxyPath,
  ) => Promise<{ workspaceId: string }>
  upstreamBaseUrl: string

  guardWrite?: (input: WriteGuardInput) => Promise<WriteGuardResult>
  fetchFn?: typeof fetch

  retryDelayMs?: number

  rateLimiter?: RateLimiter

  sessionRateLimiter?: RateLimiter
}

const proxyRateLimiter: RateLimiter = createRateLimiter(
  defaultRateLimitOptions({
    SHEETBASE_RATE_LIMIT_MAX: envPositiveInt(
      process.env.SHEETBASE_RATE_LIMIT_MAX,
    ),
    SHEETBASE_RATE_LIMIT_WINDOW_SECONDS: envPositiveInt(
      process.env.SHEETBASE_RATE_LIMIT_WINDOW_SECONDS,
    ),
  }),
)

const proxySessionRateLimiter: RateLimiter = createRateLimiter(
  sessionRateLimitOptions({
    SHEETBASE_RATE_LIMIT_MAX: envPositiveInt(
      process.env.SHEETBASE_RATE_LIMIT_MAX,
    ),
    SHEETBASE_RATE_LIMIT_SESSION_MAX: envPositiveInt(
      process.env.SHEETBASE_RATE_LIMIT_SESSION_MAX,
    ),
    SHEETBASE_RATE_LIMIT_WINDOW_SECONDS: envPositiveInt(
      process.env.SHEETBASE_RATE_LIMIT_WINDOW_SECONDS,
    ),
  }),
)

function envPositiveInt(value: string | undefined): number | undefined {
  const parsed = Number(value)

  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined
}

function rateLimitKey(principal: string): string {
  return `${RATE_LIMIT_SCOPE_DB}:${principal}`
}

function enforceProxyRateLimit(
  deps: ProxyDeps,
  principal: string,
  requestId: string,
  method: string,
  kind: 'token' | 'session',
): Response | null {
  const limiter =
    kind === 'token'
      ? (deps.rateLimiter ?? proxyRateLimiter)
      : (deps.sessionRateLimiter ?? deps.rateLimiter ?? proxySessionRateLimiter)

  try {
    const decision = limiter.hit(rateLimitKey(principal), Date.now())

    if (decision.allowed) return null
    logger.warn('proxy request rate limited', { request_id: requestId })
    metrics.httpRequests.inc({
      route: 'db_proxy',
      method,
      status: '429',
    })
    metrics.dbUpstreamRequests.inc({ category: 'rate_limited' })

    const response = stampRequestId(
      errorEnvelope({
        ...categoriseProxyError('rate_limited'),
        requestId,
      }),
      requestId,
    )

    response.headers.set(
      'retry-after',
      String(decision.retryAfterSeconds ?? 60),
    )

    return response
  } catch {
    return null
  }
}

// Content types a cross-site HTML form can send without a CORS preflight.
const CORS_SIMPLE_CONTENT_TYPES = [
  'application/x-www-form-urlencoded',
  'multipart/form-data',
  'text/plain',
]

function proxyErrorResponse(code: ProxyErrorCode, requestId: string): Response {
  const categorised = categoriseProxyError(code)

  return stampRequestId(errorEnvelope({ ...categorised, requestId }), requestId)
}

function recordProxyRequest(
  method: string,
  status: number,
  startedAt: number,
  category?: string,
): void {
  const route: HttpRoute = 'db_proxy'
  metrics.httpRequests.inc({
    route,
    method,
    status: String(status),
  })
  metrics.httpDuration.observe(
    { route, method },
    (Date.now() - startedAt) / 1000,
  )
  metrics.dbUpstreamDuration.observe(
    { method },
    (Date.now() - startedAt) / 1000,
  )
  metrics.dbUpstreamRequests.inc({ category: category ?? 'ok' })
}

const jsonValue = z.json()

const datasetRpcOperation = z.enum(DATASET_RPC_OPERATIONS)

const postgrestErrorBody = z.object({
  code: z.string().optional(),
  message: z.string().optional(),
})

function parseJson(text: string): z.output<typeof jsonValue> | null {
  try {
    return jsonValue.parse(JSON.parse(text))
  } catch {
    return null
  }
}

function observeRpcLatency(resource: string, startedAt: number): void {
  const decoded = datasetRpcOperation.safeParse(resource)
  const operation = decoded.success ? decoded.data : 'other'

  metrics.datasetRpcDuration.observe(
    { operation },
    (Date.now() - startedAt) / 1000,
  )

  if (resource === 'search') {
    metrics.searchDuration.observe({}, (Date.now() - startedAt) / 1000)
  }
}

function externalTokenErrorResponse(
  error: ExternalTokenError | null,
  requestId: string,
): Response {
  if (error) {
    const status =
      error.code === 'insufficient_scope' || error.code === 'revoked'
        ? 403
        : 401

    return stampRequestId(
      errorEnvelope({
        category:
          error.code === 'insufficient_scope'
            ? 'permission_denied'
            : error.code === 'revoked'
              ? 'permission_denied'
              : 'unauthenticated',
        status,
        message: error.message,
        requestId,
      }),
      requestId,
    )
  }

  return proxyErrorResponse('unauthenticated', requestId)
}

export async function handleProxyRequest(
  request: Request,
  rawPath: string,
  deps: ProxyDeps,
): Promise<Response> {
  const startedAt = Date.now()
  const requestId = resolveRequestId(request.headers)
  const path = parseProxyPath(rawPath)

  if (!path) {
    recordProxyRequest(request.method, 400, startedAt, 'validation_error')

    return proxyErrorResponse('invalid_path', requestId)
  }

  annotateRequest({
    db: { kind: path.kind, resource: safePathLog(path) },
  })
  const requestUrl = new URL(request.url)

  const generatedMutation =
    path.kind === 'table' &&
    /^sheet_[a-z2-7]{26}$/.test(path.resource) &&
    (request.method === 'PATCH' || request.method === 'DELETE')

  if (generatedMutation && !isValidScientificMutationQuery(requestUrl.search)) {
    recordProxyRequest(request.method, 400, startedAt, 'validation_error')

    return proxyErrorResponse('invalid_path', requestId)
  }

  const authorization = request.headers.get('authorization')
  const bearer = readBearerToken(request.headers)
  let token: string

  if (authorization !== null) {
    if (!bearer || !deps.resolveExternalToken) {
      recordProxyRequest(request.method, 401, startedAt, 'unauthenticated')

      return proxyErrorResponse('unauthenticated', requestId)
    }

    try {
      await deps.resolveExternalToken(bearer, request.method, path)
      token = bearer
    } catch (error) {
      const response = externalTokenErrorResponse(
        error instanceof ExternalTokenError ? error : null,
        requestId,
      )

      recordProxyRequest(
        request.method,
        response.status,
        startedAt,
        response.status === 401 ? 'unauthenticated' : 'permission_denied',
      )

      return response
    }

    const blocked = enforceProxyRateLimit(
      deps,
      createHash('sha256').update(bearer).digest('hex').slice(0, 16),
      requestId,
      request.method,
      'token',
    )

    annotateRequest({ auth: 'api_token' })

    if (blocked) {
      recordProxyRequest(request.method, 429, startedAt, 'rate_limited')

      return blocked
    }
  } else {
    const sessionContentType = (
      request.headers.get('content-type') ?? ''
    ).toLowerCase()

    if (
      request.method !== 'GET' &&
      request.method !== 'HEAD' &&
      CORS_SIMPLE_CONTENT_TYPES.some((type) =>
        sessionContentType.startsWith(type),
      )
    ) {
      recordProxyRequest(request.method, 415, startedAt, 'validation_error')

      return stampRequestId(
        new Response(
          JSON.stringify({
            error: {
              code: 'unsupported_media_type',
              message: 'Unsupported Content-Type for this request.',
            },
            request_id: requestId,
          }),
          {
            status: 415,
            headers: { 'content-type': 'application/json' },
          },
        ),
        requestId,
      )
    }

    const session = await deps.getSession(request.headers)

    if (!session) {
      recordProxyRequest(request.method, 401, startedAt, 'unauthenticated')

      return proxyErrorResponse('unauthenticated', requestId)
    }

    const workspace = await deps.getWorkspaceForUser(session.user.id)

    if (!workspace) {
      recordProxyRequest(request.method, 403, startedAt, 'permission_denied')

      return proxyErrorResponse('no_workspace', requestId)
    }

    annotateRequest({
      auth: 'session',
      user: { id: session.user.id },
      workspace: { id: workspace.id },
    })
    const requestedWorkspace = request.headers.get('x-sheetbase-workspace')

    if (requestedWorkspace && requestedWorkspace !== workspace.id) {
      recordProxyRequest(request.method, 403, startedAt, 'permission_denied')

      return proxyErrorResponse('workspace_mismatch', requestId)
    }

    const blocked = enforceProxyRateLimit(
      deps,
      session.session.id,
      requestId,
      request.method,
      'session',
    )

    if (blocked) {
      recordProxyRequest(request.method, 429, startedAt, 'rate_limited')

      return blocked
    }

    token = await deps.mintToken({
      userId: session.user.id,
      workspaceId: workspace.id,
      sessionId: session.session.id,

      clientId: request.headers.get('x-sheetbase-client-id') ?? null,
    })
  }

  let upstream: string

  try {
    upstream = buildUpstreamUrl(deps.upstreamBaseUrl, path, requestUrl.search, {
      external: authorization !== null,
    })
  } catch (error) {
    if (error instanceof InvalidPostgrestQueryError) {
      recordProxyRequest(request.method, 400, startedAt, 'validation_error')

      return proxyErrorResponse('invalid_path', requestId)
    }

    throw error
  }

  const headers = new Headers()
  headers.set('authorization', `Bearer ${token}`)
  headers.set('accept', 'application/json')
  headers.set(REQUEST_ID_HEADER, requestId)
  const contentType = request.headers.get('content-type')

  if (contentType) headers.set('content-type', contentType)
  const prefer = request.headers.get('prefer')

  if (generatedMutation) {
    headers.set(
      'prefer',
      'handling=strict,max-affected=1,return=representation',
    )
  } else if (prefer) headers.set('prefer', prefer)
  const range = request.headers.get('range')

  if (range) headers.set('range', range)
  const rangeUnit = request.headers.get('range-unit')

  if (rangeUnit) headers.set('range-unit', rangeUnit)

  let requestBody =
    request.method === 'GET' || request.method === 'HEAD'
      ? undefined
      : await request.text()

  let pluginWarnings: string[] = []

  if (deps.guardWrite && requestBody !== undefined) {
    const guard = await deps.guardWrite({
      method: request.method,
      kind: path.kind,
      resource: path.resource,
      query: requestUrl.search,
      body: requestBody,
      token,
    })

    if (guard.kind === 'refused') {
      recordProxyRequest(request.method, 422, startedAt, 'validation_error')

      return stampRequestId(
        errorEnvelope({
          category: 'validation_error',
          status: 422,
          message: `${guard.plugin}: ${guard.message}`,
          requestId,
        }),
        requestId,
      )
    }

    requestBody = guard.body
    pluginWarnings = guard.warnings
  }

  let response: Response

  try {
    response = await fetchUpstreamWithWakeRetry(
      deps.fetchFn ?? fetch,
      upstream,
      { method: request.method, headers, body: requestBody },
      deps.retryDelayMs ?? WAKE_RETRY_DELAY_MS,
    )

    if (path.kind === 'rpc') observeRpcLatency(path.resource, startedAt)
  } catch (error) {
    logger.error('postgrest proxy upstream fetch failed', {
      request_id: requestId,
      method: request.method,
      resource: safePathLog(path),
      error: error instanceof Error ? error.message : 'unknown',
      duration_ms: Date.now() - startedAt,
    })
    recordProxyRequest(request.method, 503, startedAt, 'service_unavailable')

    return proxyErrorResponse('upstream_unavailable', requestId)
  }

  const finalResponse = await normaliseUpstreamResponse(
    response,
    path,
    request.method,
    generatedMutation,
    requestId,
    startedAt,
  )

  if (pluginWarnings.length > 0)
    finalResponse.headers.set(
      PLUGIN_WARNINGS_HEADER,
      encodeURIComponent(pluginWarnings.join(' | ')),
    )

  return stampRequestId(finalResponse, requestId)
}

const WAKE_RETRY_DELAY_MS = 1500

const neverConnected = z.object({
  cause: z.object({
    code: z.enum([
      'ECONNREFUSED',
      'ENOTFOUND',
      'EAI_AGAIN',
      'EHOSTUNREACH',
      'UND_ERR_CONNECT_TIMEOUT',
    ]),
  }),
})

async function fetchUpstreamWithWakeRetry(
  fetchFn: typeof fetch,
  url: string | URL,
  init: RequestInit,
  delayMs: number,
): Promise<Response> {
  const pause = () => new Promise((resolve) => setTimeout(resolve, delayMs))
  const isRead = init.method === 'GET' || init.method === 'HEAD'
  let response: Response

  try {
    response = await fetchFn(url, init)
  } catch (error) {
    if (!neverConnected.safeParse(error).success) throw error
    await pause()

    return fetchFn(url, init)
  }

  if (isRead && [502, 503, 504].includes(response.status)) {
    await response.body?.cancel()
    await pause()

    return fetchFn(url, init)
  }

  return response
}

export { PLUGIN_WARNINGS_HEADER }

const SLOW_REQUEST_MS = 1000

/**
 * Node cancels the body of a fetched response once that response is garbage
 * collected, even when a new Response has taken the body over. Until the body
 * is read, its upstream response is kept alive with it; otherwise the reader
 * now and then finds it "already been read".
 */
const upstreamOfBody = new WeakMap<ReadableStream, Response>()

async function normaliseUpstreamResponse(
  response: Response,
  path: ProxyPath,
  method: string,
  generatedMutation: boolean,
  requestId: string,
  startedAt: number,
): Promise<Response> {
  const durationMs = Date.now() - startedAt

  if (response.status < 400) {
    let successfulBody: BodyInit | null = response.body

    if (response.body) upstreamOfBody.set(response.body, response)

    if (generatedMutation) {
      const text = await response.text()
      const rows = parseJson(text)

      if (Array.isArray(rows) && rows.length === 0) {
        return errorEnvelope({
          category: 'stale_version',
          status: 409,
          message: 'The scientific row changed or no longer exists.',
          requestId,
        })
      }

      successfulBody = text
    }

    annotateRequest({
      request_id: requestId,
      upstream: { status: response.status, ms: durationMs },
    })

    if (durationMs >= SLOW_REQUEST_MS) {
      logger.info('postgrest proxy slow request', {
        request_id: requestId,
        method,
        resource: safePathLog(path),
        status: response.status,
        duration_ms: durationMs,
      })
    }

    recordProxyRequest(method, response.status, startedAt, 'ok')
    const passthroughHeaders = new Headers()
    const upstreamContentType = response.headers.get('content-type')

    if (upstreamContentType) {
      passthroughHeaders.set('content-type', upstreamContentType)
    }

    for (const name of ['content-range', 'range-unit', 'preference-applied']) {
      const value = response.headers.get(name)

      if (value) passthroughHeaders.set(name, value)
    }

    return new Response(successfulBody, {
      status: response.status,
      headers: passthroughHeaders,
    })
  }

  let body: { code?: string; message?: string } | null = null
  let rawBody: string | null

  try {
    rawBody = await response.text()
    const decoded = postgrestErrorBody.safeParse(parseJson(rawBody))

    body = decoded.success ? decoded.data : null
  } catch {
    body = null
  }

  const categorised = categorisePostgrestError(response.status, body)

  const logLevel = categorised.status < 500 ? 'warn' : 'error'
  logger[logLevel]('postgrest proxy upstream error', {
    request_id: requestId,
    method,
    resource: safePathLog(path),
    upstream_status: response.status,
    category: categorised.category,
    duration_ms: durationMs,
  })
  recordProxyRequest(
    method,
    categorised.status,
    startedAt,
    categorised.category,
  )

  return errorEnvelope({ ...categorised, requestId })
}

function safePathLog(path: ProxyPath): string {
  return path.kind === 'rpc' ? `rpc/${path.resource}` : path.resource
}
