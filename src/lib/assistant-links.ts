import { RECORD_REF } from '#/lib/record-refs'

const APP_HOSTS = new Set(['sheetbase.dev', 'www.sheetbase.dev'])

const WHOLE_REF = new RegExp(`^${RECORD_REF.source}$`)

export function appPathFromHref(
  href: string | undefined,
  currentHost = typeof window === 'undefined' ? '' : window.location.host,
): string | null {
  const value = href?.trim()

  if (!value || value.startsWith('#')) return null

  if (value.startsWith('SHP-') && WHOLE_REF.test(value))
    return `/shipments/${value}`

  if (WHOLE_REF.test(value)) return `/records/${value}`

  if (value.startsWith('/') && !value.startsWith('//')) return value

  try {
    const url = new URL(value)

    if (
      (url.protocol === 'https:' || url.protocol === 'http:') &&
      (url.host === currentHost || APP_HOSTS.has(url.host))
    ) {
      return `${url.pathname}${url.search}${url.hash}`
    }
  } catch {
    // Not an absolute URL: leave it to the default renderer.
  }

  return null
}

export function recordRefFromPath(path: string): string | null {
  const [, segment] = /^\/[a-z-]+\/([^/?#]+)\/?(?:[?#].*)?$/.exec(path) ?? []
  const ref = segment ? decodeURIComponent(segment) : ''

  return WHOLE_REF.test(ref) ? ref : null
}
