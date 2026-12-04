import type { Client } from 'pg'

export async function ensureOwnUser(
  admin: Client,
  user: { id: string; name: string; workspaceId: string; role?: string },
): Promise<string> {
  await admin.query(
    `insert into internal."user"(id, name, email, "emailVerified")
     values ($1, $2, $1 || '@sheetbase.test', true)
     on conflict (id) do nothing`,
    [user.id, user.name],
  )
  await admin.query(
    `insert into api.workspace_memberships(workspace_id, user_id, role)
     values ($1, $2, $3)
     on conflict do nothing`,
    [user.workspaceId, user.id, user.role ?? 'owner'],
  )
  return user.id
}
