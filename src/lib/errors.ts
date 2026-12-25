export const ERROR_CATEGORIES = [
  'validation_error',
  'not_found',
  'permission_denied',
  'conflict',
  'stale_version',
  'missing_link',
  'invalid_transition',
  'invalid_properties',
  'template_not_instantiable',
  'unauthenticated',
  'rate_limited',
  'service_unavailable',
  'server_error',
] as const

export type ErrorCategory = (typeof ERROR_CATEGORIES)[number]

interface CategorisedError {
  category: ErrorCategory
  status: number
  message: string
  /** The database's own code for a refusal no category describes. */
  refusal?: string
}

/** Carries `refusal` to the app, which words some refusals its own way. */
export const REFUSAL_HEADER = 'x-sheetbase-refusal'

const PG_CODE_TO_CATEGORY = {
  '23505': 'conflict',
  '23503': 'validation_error',
  '23502': 'validation_error',
  '23514': 'validation_error',
  '42501': 'permission_denied',
  '42804': 'validation_error',
  '42P01': 'service_unavailable',
  '40001': 'conflict',
  '40P01': 'conflict',

  SB001: 'stale_version',
  SB002: 'missing_link',
  SB003: 'validation_error',
  SB004: 'invalid_transition',
  SB005: 'invalid_properties',
  SB006: 'template_not_instantiable', // template not instantiable (draft/archived/wrong status) (SCI-006)
} satisfies Record<string, ErrorCategory>

export function categorisePostgrestError(
  status: number,
  body: { code?: string; message?: string } | null,
): CategorisedError {
  const code = body?.code

  const category =
    code != null && code !== '' && Object.hasOwn(PG_CODE_TO_CATEGORY, code)
      ? // SAFETY: the own-key check establishes membership in the immutable literal map.
        PG_CODE_TO_CATEGORY[code as keyof typeof PG_CODE_TO_CATEGORY]
      : inferFromStatus(status)

  const refusal =
    category === 'validation_error' && /^SB\d{3}$/.test(code ?? '')
      ? code
      : undefined

  return {
    category,
    refusal,
    status:
      category === 'stale_version'
        ? 409
        : category === 'missing_link' ||
            category === 'invalid_transition' ||
            category === 'invalid_properties' ||
            category === 'template_not_instantiable'
          ? 422
          : status,
    message: body?.message ?? 'Request failed.',
  }
}

function inferFromStatus(status: number): ErrorCategory {
  if (status === 401) return 'unauthenticated'

  if (status === 403) return 'permission_denied'

  if (status === 404) return 'not_found'

  if (status === 409) return 'conflict'

  if (status === 422) return 'missing_link'

  if (status === 429) return 'rate_limited'

  if (status === 400) return 'validation_error'

  if (status >= 500) return 'service_unavailable'

  return 'server_error'
}

export function errorEnvelope({
  category,
  status,
  message,
  refusal,
  requestId,
}: CategorisedError & { requestId?: string }): Response {
  const error = { category, message }

  if (requestId) Object.assign(error, { request_id: requestId })

  return Response.json(
    { error },
    { status, headers: refusal ? { [REFUSAL_HEADER]: refusal } : undefined },
  )
}

export type ProxyErrorCode =
  | 'unauthenticated'
  | 'no_workspace'
  | 'workspace_mismatch'
  | 'invalid_path'
  | 'upstream_unavailable'
  | 'rate_limited'

const PROXY_ERROR_CATEGORY: Record<ProxyErrorCode, ErrorCategory> = {
  unauthenticated: 'unauthenticated',
  no_workspace: 'permission_denied',
  workspace_mismatch: 'permission_denied',
  invalid_path: 'validation_error',
  upstream_unavailable: 'service_unavailable',
  rate_limited: 'rate_limited',
}

const PROXY_ERROR_STATUS: Record<ProxyErrorCode, number> = {
  unauthenticated: 401,
  no_workspace: 403,
  workspace_mismatch: 403,
  invalid_path: 400,
  upstream_unavailable: 502,
  rate_limited: 429,
}

const PROXY_ERROR_MESSAGE: Record<ProxyErrorCode, string> = {
  unauthenticated: 'Sign in to use the data API.',
  no_workspace:
    'Your account has no workspace yet. Finish workspace setup first.',
  workspace_mismatch:
    'The request workspace does not match your active workspace.',
  invalid_path: 'That resource path is not allowed.',
  upstream_unavailable: 'The data service is unavailable. Try again shortly.',
  rate_limited: 'Too many requests. Slow down and try again shortly.',
}

export function categoriseProxyError(code: ProxyErrorCode): CategorisedError {
  return {
    category: PROXY_ERROR_CATEGORY[code],
    status: PROXY_ERROR_STATUS[code],
    message: PROXY_ERROR_MESSAGE[code],
  }
}
