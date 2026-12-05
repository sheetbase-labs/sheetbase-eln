function originOf(value: string | null | undefined): string | null {
  if (!value) return null

  try {
    return new URL(value).origin
  } catch {
    return null
  }
}

function firstValue(value: string | null): string | null {
  return value?.split(',')[0]?.trim() || null
}

function acceptedOrigins(
  request: Request,
  publicUrl?: string | null,
): Set<string> {
  const accepted = new Set<string>()
  const own = originOf(request.url)

  if (own) accepted.add(own)
  const configured = originOf(publicUrl)

  if (configured) {
    // A configured public URL is authoritative; forwarded headers are
    // client-controllable and must not widen the accepted set.
    accepted.add(configured)

    return accepted
  }

  const proto = firstValue(request.headers.get('x-forwarded-proto'))

  const host =
    firstValue(request.headers.get('x-forwarded-host')) ??
    request.headers.get('host')

  if ((proto === 'https' || proto === 'http') && host) {
    const forwarded = originOf(`${proto}://${host}`)

    if (forwarded) accepted.add(forwarded)
  }

  return accepted
}

/** True when an Origin or Referer URL belongs to this deployment. */
export function isSameOriginUrl(
  originOrReferer: string,
  request: Request,
  publicUrl?: string | null,
): boolean {
  const origin = originOf(originOrReferer)

  return origin !== null && acceptedOrigins(request, publicUrl).has(origin)
}

export function isSameOriginRequest(
  request: Request,
  publicUrl?: string | null,
): boolean {
  const origin = request.headers.get('origin')

  if (!origin) return false

  return acceptedOrigins(request, publicUrl).has(origin)
}
