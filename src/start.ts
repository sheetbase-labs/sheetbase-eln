import { randomBytes } from 'node:crypto'

import {
  createCsrfMiddleware,
  createMiddleware,
  createStart,
} from '@tanstack/react-start'

import {
  applySecurityHeaders,
  injectNonceIntoHtml,
} from '#/lib/security-headers'

// Sweeps, schedulers and the job queue start on the first request, once. In
// a web process they don't start at all: the worker process runs them.
const backgroundWorkMiddleware = createMiddleware().server(async ({ next }) => {
  const { startBackgroundWork } = await import('#/lib/jobs/background.server')
  void startBackgroundWork()

  return next()
})

const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === 'serverFn',
})

const apiCsrfMiddleware = createMiddleware().server(
  async ({ request, next }) => {
    const [{ enforceApiCsrf }, { env }] = await Promise.all([
      import('#/lib/api-csrf.server'),
      import('#/env.server'),
    ])

    const rejection = enforceApiCsrf(request, env.BETTER_AUTH_URL)

    if (rejection) return rejection

    return next()
  },
)

// A record's address is a page for a person and the record as JSON or JSON-LD
// for a tool that asks for data. Same address, chosen by the Accept header.
const recordAddressMiddleware = createMiddleware().server(
  async ({ request, next }) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') return next()

    const { dataFormatFromAccept, recordIdFromAddressPath } =
      await import('#/lib/record-address')

    const recordId = recordIdFromAddressPath(new URL(request.url).pathname)

    const format = recordId
      ? dataFormatFromAccept(request.headers.get('accept'))
      : null

    if (!recordId || !format) return next()

    const { handleRecordAddress } = await import('#/lib/record-address.server')

    return handleRecordAddress(request, recordId, format)
  },
)

const failureContextMiddleware = createMiddleware().server(
  async ({ request, next }) => {
    const [result, { annotateFailure, annotateSummary }] = await Promise.all([
      next(),
      import('#/lib/failure-context.server'),
    ])

    annotateSummary(request, result.response)
    await annotateFailure(result.response)

    return result
  },
)

const securityHeadersMiddleware = createMiddleware().server(
  async ({ next }) => {
    const result = await next()
    const headers = result.response.headers
    const contentType = headers.get('content-type') ?? ''

    const ownPolicy = headers.get('content-security-policy')

    if (ownPolicy && /(^|;)\s*sandbox\b/.test(ownPolicy)) {
      applySecurityHeaders(headers)
      headers.set('content-security-policy', ownPolicy)

      return result
    }

    if (!contentType.includes('text/html')) {
      applySecurityHeaders(headers)

      return result
    }

    if (headers.get('content-security-policy')?.includes('sandbox'))
      return result

    const nonce = randomBytes(16).toString('base64url')
    applySecurityHeaders(headers, undefined, nonce)
    const html = await result.response.text()
    const nonced = injectNonceIntoHtml(html, nonce)

    return {
      ...result,
      response: new Response(nonced, {
        status: result.response.status,
        statusText: result.response.statusText,
        headers: result.response.headers,
      }),
    }
  },
)

export const startInstance = createStart(() => ({
  requestMiddleware: [
    securityHeadersMiddleware,
    failureContextMiddleware,
    backgroundWorkMiddleware,
    csrfMiddleware,
    apiCsrfMiddleware,
    recordAddressMiddleware,
  ],
}))
