export const DEFAULT_DEV_USER_ID = '00000000-0000-4000-8000-000000000001'
export const DEV_USER_NAME = 'Fixture Owner'
export const DEFAULT_DEV_USER_EMAIL = 'owner@sheetbase.test'

export const DEV_SESSION_ID = 'dev-auth-free-session'

export function resolveDevUserId(configuredId?: string): string {
  return configuredId?.trim() || DEFAULT_DEV_USER_ID
}

export function devUserEmail(userId: string, configured?: string): string {
  if (configured?.trim()) return configured.trim()

  if (userId === DEFAULT_DEV_USER_ID) return DEFAULT_DEV_USER_EMAIL

  return `owner+${userId.replaceAll('-', '').slice(0, 12)}@sheetbase.test`
}

export function resolveDevUserIdentity(
  configuredId?: string,
  configured: { name?: string; email?: string } = {},
) {
  const id = resolveDevUserId(configuredId)

  return {
    id,
    name: configured.name?.trim() || DEV_USER_NAME,
    email: devUserEmail(id, configured.email),
  }
}
