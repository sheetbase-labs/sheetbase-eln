import { and, eq } from 'drizzle-orm'
import { z } from 'zod'

import { db } from '#/db/client.server'
import * as schema from '#/db/schema'
import { env } from '#/env.server'
import { getAppSession } from '#/lib/auth'
import { getScopedClient } from '#/lib/admin-platform'
import { parseRoomId } from '#/lib/collaboration/room-ids'
import {
  accessForMembership,
  roomPermissionsForRole,
} from '#/lib/collaboration/permissions'
import type { CollaborationAccessResult } from '#/lib/collaboration/permissions'

export interface CollaborationUserInfo {
  id: string
  name: string
  avatar: string | null
}

export type RoomAccessResolution =
  | {
      ok: true
      userId: string
      userInfo: CollaborationUserInfo
      permissions: CollaborationAccessResult & { ok: true }

      objectState: 'writable' | 'read_only'
    }
  | { ok: false; status: number; code: string; message: string }

export interface CollaborationAuthDeps {
  getSession: typeof getAppSession

  getMembership: (
    userId: string,
    workspaceId: string,
  ) => Promise<{ role: string; suspendedAt: Date | null } | null>

  objectState: (
    kind: 'record' | 'sheet' | 'dataset',
    workspaceId: string,
    objectId: string,
    userId: string,
  ) => Promise<'writable' | 'read_only' | 'denied'>

  getUserAvatar: (userId: string) => Promise<string | null>

  getWorkspaceStatus: (workspaceId: string) => Promise<string | null>
}

export const realCollaborationAuthDeps: CollaborationAuthDeps = {
  getSession: getAppSession,
  getMembership: async (userId, workspaceId) => {
    const row = await db.query.workspaceMemberships.findFirst({
      where: and(
        eq(schema.workspaceMemberships.userId, userId),
        eq(schema.workspaceMemberships.workspaceId, workspaceId),
      ),
    })

    return row ? { role: row.role, suspendedAt: row.suspendedAt } : null
  },
  objectState: collaborationObjectState,
  getWorkspaceStatus: async (workspaceId) => {
    const row = await db.query.workspaces.findFirst({
      where: eq(schema.workspaces.id, workspaceId),
      columns: { status: true },
    })

    return row?.status ?? null
  },
  getUserAvatar: lookupAvatar,
}

export async function collaborationObjectState(
  kind: 'record' | 'sheet' | 'dataset',
  workspaceId: string,
  objectId: string,
  userId: string,
): Promise<'writable' | 'read_only' | 'denied'> {
  const { client, release } = await getScopedClient(workspaceId, userId)

  try {
    const { rows } = await client.query<{ state: string }>(
      'select api.collaboration_object_state($1, $2) as state',
      [kind, objectId],
    )

    const state = rows[0]?.state

    return state === 'writable' || state === 'read_only' ? state : 'denied'
  } finally {
    await release()
  }
}

export function isCollaborationEnabled(): boolean {
  return env.SHEETBASE_COLLABORATION !== 'off'
}

export async function resolveRoomAccess(
  headers: Headers,
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- The room id arrives on a live-editing connection request; it is decoded against the room-id parser immediately below.
  room: unknown,
  deps: CollaborationAuthDeps = realCollaborationAuthDeps,
): Promise<RoomAccessResolution> {
  if (!isCollaborationEnabled()) {
    return {
      ok: false,
      status: 503,
      code: 'collaboration_disabled',
      message: 'Live collaboration is turned off on this deployment.',
    }
  }

  const roomId = z.string().safeParse(room)

  if (!roomId.success) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_room',
      message: 'A room id string is required.',
    }
  }

  const parsed = parseRoomId(roomId.data)

  if (!parsed.ok) {
    return {
      ok: false,
      status: 403,
      code: 'invalid_room',
      message: 'Unknown room.',
    }
  }

  const session = await deps.getSession(headers)

  if (!session) {
    return {
      ok: false,
      status: 401,
      code: 'unauthenticated',
      message: 'Sign in to collaborate.',
    }
  }

  const workspaceStatus = await deps.getWorkspaceStatus(parsed.workspaceId)

  if (workspaceStatus !== 'active') {
    return {
      ok: false,
      status: 403,
      code: 'forbidden',
      message: 'This workspace is not active.',
    }
  }

  const state = await deps.objectState(
    parsed.kind,
    parsed.workspaceId,
    parsed.objectId,
    session.user.id,
  )

  if (state === 'denied') {
    return {
      ok: false,
      status: 403,
      code: 'forbidden',
      message: 'No access to this object.',
    }
  }

  const membership = await deps.getMembership(
    session.user.id,
    parsed.workspaceId,
  )

  const access = accessForMembership(membership)

  if (!access.ok) {
    return {
      ok: false,
      status: 403,
      code:
        access.reason === 'suspended' ? 'membership_suspended' : 'forbidden',
      message:
        access.reason === 'suspended'
          ? 'This membership is suspended.'
          : 'No access to this workspace.',
    }
  }

  const permissions =
    state === 'read_only'
      ? roomPermissionsForRole('viewer', 'read_only')
      : access.permissions

  return {
    ok: true,
    userId: session.user.id,
    userInfo: {
      id: session.user.id,
      name: session.user.name,

      avatar: await deps.getUserAvatar(session.user.id),
    },
    objectState: state,
    permissions: { ...access, permissions },
  }
}

async function lookupAvatar(userId: string): Promise<string | null> {
  const row = await db.query.user.findFirst({
    where: eq(schema.user.id, userId),
    columns: { image: true },
  })

  return row?.image ?? null
}
