import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { eq, sql } from 'drizzle-orm'

import * as schema from '#/db/schema'

type Db = NodePgDatabase<typeof schema>

interface BootstrapUser {
  id: string
  name: string
}

export function workspaceSlugForUser(userId: string): string {
  return `ws-${userId}`
}

export async function joinWorkspaceByEmailDomain(
  db: Db,
  userId: string,
): Promise<string | null> {
  const result = await db.execute<{ id: string | null }>(
    sql`select internal.join_workspace_by_email_domain(${userId}) as id`,
  )

  return result.rows[0]?.id ?? null
}

export async function bootstrapWorkspaceForUser(
  db: Db,
  user: BootstrapUser,
): Promise<{ workspaceId: string; created: boolean }> {
  return await db.transaction(async (tx) => {
    const existing = await tx.query.workspaceMemberships.findFirst({
      where: eq(schema.workspaceMemberships.userId, user.id),
    })

    if (existing) {
      return { workspaceId: existing.workspaceId, created: false }
    }

    const inserted = await tx
      .insert(schema.workspaces)
      .values({
        slug: workspaceSlugForUser(user.id),
        // Email-link sign-in gives a person no name, so the first workspace
        // would be called "'s workspace".
        name: user.name.trim()
          ? `${user.name.trim()}'s workspace`
          : 'My workspace',
      })
      .onConflictDoNothing({ target: schema.workspaces.slug })
      .returning({ id: schema.workspaces.id })

    const workspaceId =
      inserted.length > 0
        ? inserted[0].id
        : (
            await tx.query.workspaces.findFirst({
              where: eq(schema.workspaces.slug, workspaceSlugForUser(user.id)),
            })
          )?.id

    if (!workspaceId) {
      throw new Error('workspace bootstrap failed to establish a workspace')
    }

    await tx
      .insert(schema.workspaceMemberships)
      .values({ workspaceId, userId: user.id, role: 'owner' })
      .onConflictDoNothing({
        target: [
          schema.workspaceMemberships.workspaceId,
          schema.workspaceMemberships.userId,
        ],
      })

    return { workspaceId, created: true }
  })
}
