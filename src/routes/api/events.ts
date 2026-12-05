import { annotateRequest } from '#/lib/request-log'
import { createFileRoute } from '@tanstack/react-router'
import { eq } from 'drizzle-orm'

import { db } from '#/db/client.server'
import * as schema from '#/db/schema'
import { pickActiveMembership } from '#/lib/active-membership'
import { getAppSession } from '#/lib/auth'
import { handleSseRequest } from '#/lib/sse-events'
import { isWorkspaceStaffRole } from '#/lib/workspace-roles'
import {
  latestChangeEventSequence,
  readChangeEvents,
  subscribeToChangeEvents,
} from '#/lib/sse-subscribe'

async function resolveActiveStaffWorkspace(
  userId: string,
): Promise<{ id: string } | null> {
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

  if (
    !membership ||
    membership.suspendedAt ||
    !isWorkspaceStaffRole(membership.role)
  ) {
    return null
  }

  return { id: membership.workspaceId }
}

const handler = ({ request }: { request: Request }) => {
  return handleSseRequest(request, {
    getSession: getAppSession,
    getWorkspaceForUser: async (userId) => {
      const workspace = await resolveActiveStaffWorkspace(userId)

      if (workspace) annotateRequest({ workspace: { id: workspace.id } })

      return workspace
    },
    readEvents: (workspaceId, afterSeq, limit, userId) =>
      readChangeEvents(workspaceId, userId, afterSeq, limit),
    latestSequence: (workspaceId, userId) =>
      latestChangeEventSequence(workspaceId, userId),
    subscribe: (workspaceId, onEvent, userId) =>
      subscribeToChangeEvents(workspaceId, userId, onEvent),
    isSessionValid: async (headers, workspaceId) => {
      const session = await getAppSession(headers)

      if (!session) return false
      const workspace = await resolveActiveStaffWorkspace(session.user.id)

      return workspace !== null && workspace.id === workspaceId
    },
    now: () => Date.now(),
  })
}

export const Route = createFileRoute('/api/events')({
  server: {
    handlers: {
      GET: handler,
    },
  },
})
