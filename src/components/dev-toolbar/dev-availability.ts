export function devToolbarAvailable({
  dev,
  role,
  enabled,
}: {
  dev: boolean
  role: string | null | undefined
  enabled: boolean
}): boolean {
  if (dev) return enabled

  return enabled && (role === 'owner' || role === 'admin')
}
