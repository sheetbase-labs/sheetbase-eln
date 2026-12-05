import { createServerFn } from '@tanstack/react-start'

export const twoFactorQueryKey = ['two-factor-status'] as const

export interface TwoFactorStatus {
  available: boolean
  enabled: boolean

  needsPassword: boolean

  emailLinkEnabled: boolean
}

export const getTwoFactorStatusFn = createServerFn({ method: 'GET' }).handler(
  async (): Promise<TwoFactorStatus> => {
    const [
      { getRequestHeaders },
      { getAppSession, getAuthMethods, isDevAuthFreeEnabled },
      { and, eq, isNotNull },
      { db },
      { account, user },
    ] = await Promise.all([
      import('@tanstack/react-start/server'),
      import('#/lib/auth'),
      import('drizzle-orm'),
      import('#/db/client.server'),
      import('#/db/schema'),
    ])

    const appSession = await getAppSession(getRequestHeaders())

    if (!appSession) throw new Error('Your session has ended. Sign in again.')
    const emailLinkEnabled = getAuthMethods().emailLink

    if (isDevAuthFreeEnabled()) {
      return {
        available: false,
        enabled: false,
        needsPassword: false,
        emailLinkEnabled,
      }
    }

    const [[row], credentials] = await Promise.all([
      db
        .select({ enabled: user.twoFactorEnabled })
        .from(user)
        .where(eq(user.id, appSession.user.id))
        .limit(1),
      db
        .select({ id: account.id })
        .from(account)
        .where(
          and(
            eq(account.userId, appSession.user.id),
            eq(account.providerId, 'credential'),
            isNotNull(account.password),
          ),
        )
        .limit(1),
    ])

    return {
      available: true,
      enabled: row.enabled,
      needsPassword: credentials.length > 0,
      emailLinkEnabled,
    }
  },
)
