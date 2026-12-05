import { isSameOriginRequest, isSameOriginUrl } from '#/lib/request-origin'

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

// Prefixes that authenticate without the session cookie, or that Better Auth
// protects itself. A new non-cookie callback route under /api must either send
// an Authorization header or be added here with its auth mechanism.
const EXEMPT_PREFIXES = [
  '/api/auth/', // Better Auth: own CSRF handling, OAuth and SAML callbacks
  '/api/wopi/', // WOPI access_token query parameter
  '/api/pipelines/webhook/', // webhook secret
  '/api/parsers/', // parser webhook secret
]

function reject(): Response {
  return new Response(
    JSON.stringify({
      error: {
        code: 'csrf_rejected',
        message: 'Cross-site API requests are not permitted.',
      },
    }),
    { status: 403, headers: { 'content-type': 'application/json' } },
  )
}

/**
 * Returns a 403 response when a cookie-authenticated mutating /api request
 * does not provably originate from this deployment, otherwise null.
 */
export function enforceApiCsrf(
  request: Request,
  publicUrl?: string | null,
): Response | null {
  if (SAFE_METHODS.has(request.method.toUpperCase())) return null

  const { pathname } = new URL(request.url)

  if (!pathname.startsWith('/api/')) return null

  if (EXEMPT_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return null

  if (request.headers.has('authorization')) return null

  if (!request.headers.has('cookie')) return null

  if (request.headers.get('sec-fetch-site') === 'cross-site') return reject()

  if (request.headers.has('origin')) {
    return isSameOriginRequest(request, publicUrl) ? null : reject()
  }

  const referer = request.headers.get('referer')

  if (referer) {
    return isSameOriginUrl(referer, request, publicUrl) ? null : reject()
  }

  // Browsers always send Origin on cross-origin mutations; a cookie-bearing
  // request with no provenance headers is not a browser same-origin call.
  return reject()
}
