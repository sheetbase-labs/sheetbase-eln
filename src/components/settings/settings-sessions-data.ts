import { createServerFn } from '@tanstack/react-start'

export interface MySession {
  id: string

  token: string | null
  ipAddress: string | null
  userAgent: string | null
  createdAt: string
  expiresAt: string
  current: boolean
}

export const listMySessionsFn = createServerFn({ method: 'GET' }).handler(
  async (): Promise<MySession[]> => {
    const [{ getRequestHeaders }, { getAppSession, isDevAuthFreeEnabled }] =
      await Promise.all([
        import('@tanstack/react-start/server'),
        import('#/lib/auth'),
      ])

    const headers = getRequestHeaders()
    const appSession = await getAppSession(headers)

    if (!appSession) {
      throw new Error('Your session has ended. Sign in to manage your devices.')
    }

    if (isDevAuthFreeEnabled()) {
      const now = new Date()

      return [
        {
          id: appSession.session.id,
          token: null,
          ipAddress: null,
          userAgent: null,
          createdAt: now.toISOString(),
          expiresAt: new Date(now.getTime() + 30 * 60 * 1000).toISOString(),
          current: true,
        },
      ]
    }

    const { auth } = await import('#/lib/auth')
    const sessions = await auth.api.listSessions({ headers })

    return sessions.map((session) => ({
      id: session.id,
      token: session.token,
      ipAddress: session.ipAddress ?? null,
      userAgent: session.userAgent ?? null,
      createdAt: new Date(session.createdAt).toISOString(),
      expiresAt: new Date(session.expiresAt).toISOString(),
      current: session.id === appSession.session.id,
    }))
  },
)
