const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

const hostOf = (value: string | null): string | null => {
  if (!value) return null

  try {
    return new URL(value.includes('://') ? value : `http://${value}`).hostname
  } catch {
    return null
  }
}

export interface LiveLinkSetting {
  /** The install signs every visitor in without a password or link. */
  signsEveryoneIn: boolean
  /** The person running this machine asked for the live link here. */
  thisMachine: boolean
  /** The address the app says it is served at. */
  appUrl: string
}

/**
 * Whether the live link is refused for this request.
 *
 * An install that signs every visitor in lets anyone switch the link on and run
 * code, so it is refused, with one exception: a developer's own machine. That
 * needs all of: the person set SHEETBASE_LIVE_LINK_THIS_MACHINE, the app's own
 * address is this machine, and the request names this machine and carries no
 * forwarding header (so it did not come through a proxy or a public name).
 */
export function liveLinkRefused(
  request: Request,
  setting: LiveLinkSetting,
): boolean {
  if (!setting.signsEveryoneIn) return false

  if (!setting.thisMachine) return true
  const appHost = hostOf(setting.appUrl)
  const requestHost = hostOf(request.headers.get('host'))

  const forwarded = [...request.headers.keys()].some((name) =>
    name.startsWith('x-forwarded-'),
  )

  const onThisMachine =
    appHost !== null &&
    requestHost !== null &&
    LOOPBACK.has(appHost) &&
    LOOPBACK.has(requestHost) &&
    !forwarded

  return !onThisMachine
}
