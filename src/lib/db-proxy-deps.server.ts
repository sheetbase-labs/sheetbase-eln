import { pickActiveMembership } from '#/lib/active-membership'
import { eq } from 'drizzle-orm'

import { db } from '#/db/client.server'
import * as schema from '#/db/schema'
import { env } from '#/env.server'
import { getAppSession } from '#/lib/auth'
import { resolveExternalToken } from '#/lib/external-token'
import { mintPostgrestToken } from '#/lib/postgrest-token'
import type { ProxyDeps } from '#/lib/postgrest-proxy'

export const dbProxyDeps: ProxyDeps = {
  getSession: getAppSession,
  getWorkspaceForUser: async (userId) => {
    const [preference, memberships] = await Promise.all([
      db.query.userPreferences.findFirst({
        where: eq(schema.userPreferences.userId, userId),
      }),
      db.query.workspaceMemberships.findMany({
        where: eq(schema.workspaceMemberships.userId, userId),
      }),
    ])

    const membership = pickActiveMembership(
      memberships,
      preference?.activeWorkspaceId,
    )

    return membership && !membership.suspendedAt
      ? { id: membership.workspaceId }
      : null
  },
  mintToken: (input) => mintPostgrestToken(env.PGRST_JWT_SECRET, input),
  resolveExternalToken: (token, method, path) =>
    resolveExternalToken(db, token, env.PGRST_JWT_SECRET, method, path),
  upstreamBaseUrl: env.POSTGREST_URL,
  guardWrite: async (input) => {
    const { guardRecordWrite } =
      await import('#/lib/extensions/record-hooks.server')

    return guardRecordWrite(input)
  },
}
