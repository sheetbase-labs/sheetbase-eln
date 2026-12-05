const RESOURCE_SEGMENT = /^[a-z][a-z0-9_]*$/
const QUERY_KEY = /^[a-zA-Z_][a-zA-Z0-9_.]*$/
const MAX_QUERY_VALUE_LENGTH = 500

export type ProxyPath =
  { kind: 'table'; resource: string } | { kind: 'rpc'; resource: string }

export function parseProxyPath(raw: string): ProxyPath | null {
  const segments = raw.split('/')

  if (segments.length === 1 && RESOURCE_SEGMENT.test(segments[0])) {
    return { kind: 'table', resource: segments[0] }
  }

  if (
    segments.length === 2 &&
    segments[0] === 'rpc' &&
    RESOURCE_SEGMENT.test(segments[1])
  ) {
    return { kind: 'rpc', resource: segments[1] }
  }

  return null
}

export interface SanitizeQueryOptions {
  /** External API tokens may not embed related resources via `select`. */
  readonly external?: boolean
}

export function sanitizeQuery(
  search: string,
  options: SanitizeQueryOptions = {},
): string {
  const incoming = new URLSearchParams(search)
  const safe = new URLSearchParams()

  for (const [key, value] of incoming) {
    if (!QUERY_KEY.test(key) || value.length > MAX_QUERY_VALUE_LENGTH) {
      throw new InvalidPostgrestQueryError()
    }

    // PostgREST resource embedding (`select=*,other(*)`) joins tables that the
    // token scope check on the top-level resource never sees. Fail closed.
    if (options.external && key === 'select' && /[()]/.test(value)) {
      throw new InvalidPostgrestQueryError()
    }

    safe.append(key, value)
  }

  const out = safe.toString()

  return out ? `?${out}` : ''
}

export class InvalidPostgrestQueryError extends Error {
  constructor() {
    super('Invalid PostgREST query parameter.')
    this.name = 'InvalidPostgrestQueryError'
  }
}

const UUID_FILTER =
  /^eq\.[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const VERSION_FILTER = /^eq\.[1-9][0-9]*$/

export function isValidScientificMutationQuery(search: string): boolean {
  const query = new URLSearchParams(search)
  const ids = query.getAll('id')
  const versions = query.getAll('version')

  return (
    [...query.keys()].every((key) => key === 'id' || key === 'version') &&
    ids.length === 1 &&
    versions.length === 1 &&
    UUID_FILTER.test(ids[0]) &&
    VERSION_FILTER.test(versions[0])
  )
}

export function buildUpstreamUrl(
  baseUrl: string,
  path: ProxyPath,
  search: string,
  options: SanitizeQueryOptions = {},
): string {
  const suffix =
    path.kind === 'rpc' ? `/rpc/${path.resource}` : `/${path.resource}`

  return `${baseUrl}${suffix}${sanitizeQuery(search, options)}`
}
