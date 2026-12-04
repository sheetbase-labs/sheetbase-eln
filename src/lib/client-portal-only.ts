const CLIENT_PATHS = ['/client-portal', '/sign-in', '/accept-invitation']

export function clientPortalRedirect(
  role: string | null | undefined,
  pathname: string,
): { to: '/client-portal' } | null {
  if (role !== 'client_viewer') return null

  const allowed = CLIENT_PATHS.some(
    (path) => pathname === path || pathname.startsWith(`${path}/`),
  )

  return allowed ? null : { to: '/client-portal' }
}
