import { annotateRequest } from '#/lib/request-log'
import { createFileRoute } from '@tanstack/react-router'
import { eq } from 'drizzle-orm'

import { db } from '#/db/client.server'
import * as schema from '#/db/schema'
import { getAppSession } from '#/lib/auth'
import { handleSseRequest } from '#/lib/sse-events'
import {
  latestChangeEventSequence,
  readChangeEvents,
  subscribeToChangeEvents,
} from '#/lib/sse-subscribe'

const handler = ({ request }: { request: Request }) => {
  return handleSseRequest(request, {
    getSession: getAppSession,
    getWorkspaceForUser: async (userId) => {
      const membership = await db.query.workspaceMemberships.findFirst({
        where: eq(schema.workspaceMemberships.userId, userId),
      })

      if (membership)
        annotateRequest({ workspace: { id: membership.workspaceId } })

      return membership ? { id: membership.workspaceId } : null
    },
    readEvents: (workspaceId, afterSeq, limit) =>
      readChangeEvents(workspaceId, afterSeq, limit),
    latestSequence: (workspaceId) => latestChangeEventSequence(workspaceId),
    subscribe: (workspaceId, onEvent) =>
      subscribeToChangeEvents(workspaceId, onEvent),
    isSessionValid: async (headers) => {
      const session = await getAppSession(headers)

      return !!session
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
