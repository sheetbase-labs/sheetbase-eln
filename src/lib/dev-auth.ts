import { and, eq, isNull } from 'drizzle-orm'

import { db } from '#/db/client.server'
import {
  session,
  user,
  userPreferences,
  workspaceMemberships,
} from '#/db/schema'
import { pickActiveMembership } from '#/lib/active-membership'
import { env } from '#/env.server'
import { parseViewAsCookie, personaSessionId } from '#/lib/demo-persona'
import {
  DEFAULT_DEV_USER_EMAIL,
  DEV_SESSION_ID,
  DEV_USER_NAME,
  devUserEmail,
} from '#/lib/dev-identity'

export { DEV_SESSION_ID }

export { DEFAULT_DEV_USER_EMAIL as DEV_USER_EMAIL, DEV_USER_NAME }

export interface AppSession {
  user: {
    id: string
    name: string
    email: string
  }
  session: {
    id: string
  }
}

export function isDevAuthFreeEnabled(): boolean {
  return env.SHEETBASE_ENV === 'development' && env.SHEETBASE_DEV_AUTH_FREE
}

export interface DevIdentityRow {
  name: string
  email: string
}

export type FindDevIdentity = (
  userId: string,
) => Promise<DevIdentityRow | undefined>

const findDevIdentityRow: FindDevIdentity = (userId) =>
  db.query.user.findFirst({
    where: eq(user.id, userId),
    columns: { name: true, email: true },
  })

async function devIdentity(
  userId: string,
  findIdentity: FindDevIdentity,
): Promise<{ name: string; email: string }> {
  const row = await findIdentity(userId)

  return {
    name: row?.name.trim() || DEV_USER_NAME,
    email: row?.email || devUserEmail(userId),
  }
}

async function demoWorkspaceId(): Promise<string | null> {
  const id = env.SHEETBASE_DEV_USER_ID

  const [preference, memberships] = await Promise.all([
    db.query.userPreferences.findFirst({
      where: eq(userPreferences.userId, id),
    }),
    db
      .select()
      .from(workspaceMemberships)
      .where(eq(workspaceMemberships.userId, id)),
  ])

  return (
    pickActiveMembership(memberships, preference?.activeWorkspaceId)
      ?.workspaceId ?? null
  )
}

async function resolveViewAs(
  headers: Headers | undefined,
): Promise<{ userId: string; workspaceId: string } | null> {
  const chosen = parseViewAsCookie(headers?.get('cookie'))

  if (!chosen || chosen === env.SHEETBASE_DEV_USER_ID) return null
  const workspaceId = await demoWorkspaceId()

  if (!workspaceId) return null

  const member = await db
    .select({ id: workspaceMemberships.userId })
    .from(workspaceMemberships)
    .where(
      and(
        eq(workspaceMemberships.workspaceId, workspaceId),
        eq(workspaceMemberships.userId, chosen),
        isNull(workspaceMemberships.suspendedAt),
      ),
    )
    .limit(1)

  return member.length > 0 ? { userId: chosen, workspaceId } : null
}

const personaSessions = new Set<string>()

async function ensurePersonaSession(
  userId: string,
  workspaceId: string,
): Promise<string> {
  const id = personaSessionId(userId)

  if (personaSessions.has(id)) return id
  const expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)
  await db
    .insert(session)
    .values({ id, token: `${id}-token`, userId, expiresAt })
    .onConflictDoUpdate({
      target: session.id,
      set: { userId, expiresAt, updatedAt: new Date() },
    })
  await db
    .insert(userPreferences)
    .values({ userId, activeWorkspaceId: workspaceId })
    .onConflictDoUpdate({
      target: userPreferences.userId,
      set: { activeWorkspaceId: workspaceId, updatedAt: new Date() },
    })
  personaSessions.add(id)

  return id
}

export async function getDevSession(
  headers?: Headers,
  findIdentity: FindDevIdentity = findDevIdentityRow,
): Promise<AppSession> {
  const viewAs = await resolveViewAs(headers)
  const id = viewAs?.userId ?? env.SHEETBASE_DEV_USER_ID

  return {
    user: { id, ...(await devIdentity(id, findIdentity)) },
    session: {
      id: viewAs
        ? await ensurePersonaSession(viewAs.userId, viewAs.workspaceId)
        : DEV_SESSION_ID,
    },
  }
}
