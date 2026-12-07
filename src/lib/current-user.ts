import { and, eq, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'

import { db } from '#/db/client.server'
import * as schema from '#/db/schema'
import { pickActiveMembership } from '#/lib/active-membership'
import { getAppSession, isDevAuthFreeEnabled } from '#/lib/auth'
import { isCollaborationEnabled } from '#/lib/collaboration/access.server'
import { hasDataAccess } from '#/lib/data-access-roles'
import { resolveSettingsAccess } from '#/lib/settings-access'
import type { SettingsAccessMap } from '#/lib/settings-access'

export interface CurrentContext {
  user: { id: string; name: string; email: string }
  workspace: {
    id: string
    slug: string
    name: string
    role: string

    suspended?: boolean

    settingsAccess?: SettingsAccessMap
    username?: string | null
  } | null

  accessContacts?: Array<{ name: string; email: string; role: string }>

  workspaces: Array<{
    id: string
    slug: string
    name: string
    role: string
    suspended?: boolean
  }>

  timeZone: string

  clock?: '12h' | '24h'

  alwaysShowLayout?: boolean

  collaborationEnabled: boolean

  authFree?: boolean

  dataAccess?: boolean
}

export async function listAccessContacts(
  workspaceId: string,
): Promise<NonNullable<CurrentContext['accessContacts']>> {
  const rows = await db
    .select({
      name: schema.user.name,
      email: schema.user.email,
      role: schema.workspaceMemberships.role,
      suspendedAt: schema.workspaceMemberships.suspendedAt,
    })
    .from(schema.workspaceMemberships)
    .innerJoin(
      schema.user,
      eq(schema.user.id, schema.workspaceMemberships.userId),
    )
    .where(
      and(
        eq(schema.workspaceMemberships.workspaceId, workspaceId),
        inArray(schema.workspaceMemberships.role, ['owner', 'admin']),
      ),
    )

  return rows
    .filter((row) => !row.suspendedAt)
    .map(({ name, email, role }) => ({ name, email, role }))
}

const DISPLAY_PREFERENCES = z
  .object({
    clock: z.enum(['12h', '24h']).catch('24h'),
    alwaysShowLayout: z.boolean().catch(false),
  })
  .catch({ clock: '24h', alwaysShowLayout: false })

const SETTINGS_ACCESS_ROW = z.object({
  area: z.string(),
  role: z.string(),
  level: z.string(),
})

export async function getCurrentContext(
  headers: Headers,
): Promise<CurrentContext | null> {
  const session = await getAppSession(headers)

  if (!session) return null

  const [preference, memberships] = await Promise.all([
    db.query.userPreferences.findFirst({
      where: eq(schema.userPreferences.userId, session.user.id),
    }),
    db.query.workspaceMemberships.findMany({
      where: eq(schema.workspaceMemberships.userId, session.user.id),
      with: { workspace: true },
    }),
  ])

  const membership = pickActiveMembership(
    memberships,
    preference?.activeWorkspaceId,
  )

  const suspended = Boolean(membership?.suspendedAt)

  const [workspaceSettings, settingsAccessRows, accessContacts] =
    await Promise.all([
      membership
        ? db.query.workspaceSettings.findFirst({
            where: eq(
              schema.workspaceSettings.workspaceId,
              membership.workspaceId,
            ),
          })
        : undefined,
      membership
        ? db
            .execute(
              sql`
            SELECT area, role, level FROM api.settings_access
             WHERE workspace_id = ${membership.workspaceId}::uuid
               AND role IN (${membership.role}, ${membership.customRoleId ? `custom:${membership.customRoleId}` : membership.role})
          `,
            )
            .then((result) => z.array(SETTINGS_ACCESS_ROW).parse(result.rows))
        : undefined,
      membership && suspended ? listAccessContacts(membership.workspaceId) : [],
    ])

  const settingsAccess =
    membership && settingsAccessRows
      ? resolveSettingsAccess(
          membership.role,
          settingsAccessRows,
          membership.customRoleId,
        )
      : undefined

  const displayPreferences = DISPLAY_PREFERENCES.parse(preference?.preferences)

  return {
    user: {
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
    },
    workspace: membership
      ? {
          id: membership.workspace.id,
          slug: membership.workspace.slug,
          name: membership.workspace.name,
          role: membership.role,
          username: membership.username ?? null,
          suspended,
          settingsAccess,
        }
      : null,
    accessContacts,
    timeZone: preference?.timezone ?? workspaceSettings?.timezone ?? 'UTC',
    clock: displayPreferences.clock,
    alwaysShowLayout: displayPreferences.alwaysShowLayout,
    workspaces: memberships.map((item) => ({
      id: item.workspace.id,
      slug: item.workspace.slug,
      name: item.workspace.name,
      role: item.role,
      suspended: Boolean(item.suspendedAt),
    })),
    collaborationEnabled: isCollaborationEnabled(),
    authFree: isDevAuthFreeEnabled(),
    dataAccess: Boolean(
      membership &&
      !suspended &&
      hasDataAccess(membership.role, workspaceSettings?.dataAccessRoles),
    ),
  }
}

export async function resolveUserNames(
  userIds: string[],
): Promise<Record<string, string>> {
  if (userIds.length === 0) return {}
  const uniqueIds = [...new Set(userIds)].filter(Boolean)

  if (uniqueIds.length === 0) return {}

  const rows = await db
    .select({ id: schema.user.id, name: schema.user.name })
    .from(schema.user)
    .where(inArray(schema.user.id, uniqueIds))

  const map: Record<string, string> = {}

  for (const r of rows) map[r.id] = r.name

  return map
}
