export type SecurityHeaderMode = 'production' | 'development'

export const CONTENT_SECURITY_POLICY = 'content-security-policy'
export const X_CONTENT_TYPE_OPTIONS = 'x-content-type-options'
export const REFERRER_POLICY = 'referrer-policy'
export const X_FRAME_OPTIONS = 'x-frame-options'
export const PERMISSIONS_POLICY = 'permissions-policy'

export function officeEditorOrigin(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const raw = env.OFFICE_EDITOR_URL

  if (!raw) return null

  try {
    return new URL(raw).origin
  } catch {
    return null
  }
}

export function resolveSecurityHeaderMode(
  env: NodeJS.ProcessEnv = process.env,
): SecurityHeaderMode {
  return env.NODE_ENV === 'production' ? 'production' : 'development'
}

export function buildContentSecurityPolicy(
  mode: SecurityHeaderMode = resolveSecurityHeaderMode(),
  nonce?: string,
): string {
  const scriptSrc =
    mode === 'development'
      ? "'self' 'unsafe-inline' 'unsafe-eval'"
      : nonce
        ? `'self' 'nonce-${nonce}'`
        : "'self' 'unsafe-inline'"

  const avatarImg = ' https://avatars.githubusercontent.com'
  const connectSrc = mode === 'production' ? `'self'` : `'self' ws: wss:`

  const editorOrigin = officeEditorOrigin()
  const editorSource = editorOrigin ? ` ${editorOrigin}` : ''

  return [
    "default-src 'self'",
    "base-uri 'self'",
    `form-action 'self'${editorSource}`,

    "frame-ancestors 'self'",
    `frame-src 'self'${editorSource}`,
    "object-src 'none'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob:${avatarImg}`,
    "font-src 'self' data:",
    `connect-src ${connectSrc}`,
    "worker-src 'self' blob:",
  ].join('; ')
}

export function injectNonceIntoHtml(html: string, nonce: string): string {
  return html
    .replace(/<script(?![^>]*\bsrc=)([^>]*?)>/gi, (match, attrs: string) =>
      /\snonce=/.test(attrs) ? match : `<script${attrs} nonce="${nonce}">`,
    )
    .replace(/<style(?![^>]*\bsrc=)([^>]*?)>/gi, (match, attrs: string) =>
      /\snonce=/.test(attrs) ? match : `<style${attrs} nonce="${nonce}">`,
    )
}

export function securityHeaderEntries(
  mode: SecurityHeaderMode = resolveSecurityHeaderMode(),
  nonce?: string,
): Array<[string, string]> {
  return [
    [CONTENT_SECURITY_POLICY, buildContentSecurityPolicy(mode, nonce)],
    [X_CONTENT_TYPE_OPTIONS, 'nosniff'],
    [REFERRER_POLICY, 'strict-origin-when-cross-origin'],
    [X_FRAME_OPTIONS, 'SAMEORIGIN'],
    [
      PERMISSIONS_POLICY,
      'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    ],
  ]
}

export function applySecurityHeaders(
  headers: Headers,
  mode: SecurityHeaderMode = resolveSecurityHeaderMode(),
  nonce?: string,
): Headers {
  for (const [name, value] of securityHeaderEntries(mode, nonce)) {
    headers.set(name, value)
  }

  return headers
}

export function stampSecurityHeaders(
  response: Response,
  mode: SecurityHeaderMode = resolveSecurityHeaderMode(),
  nonce?: string,
): Response {
  applySecurityHeaders(response.headers, mode, nonce)

  return response
}
