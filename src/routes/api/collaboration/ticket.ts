import { createFileRoute } from '@tanstack/react-router'

import {
  realCollaborationAuthDeps,
  resolveRoomAccess,
} from '#/lib/collaboration/access.server'
import { canWriteInRoom } from '#/lib/collaboration/permissions'
import { requestErrorResponse } from '#/lib/request-auth'

const handler = async ({ request }: { request: Request }) => {
  const room = new URL(request.url).searchParams.get('room')

  const resolved = await resolveRoomAccess(
    request.headers,
    room,
    realCollaborationAuthDeps,
  )

  if (!resolved.ok) {
    return requestErrorResponse(
      resolved.status,
      resolved.code,
      resolved.message,
    )
  }

  return Response.json(
    {
      userId: resolved.userId,
      name: resolved.userInfo.name,
      avatar: resolved.userInfo.avatar,
      canWrite: canWriteInRoom(resolved.permissions.permissions),
    },
    { headers: { 'Cache-Control': 'private, no-store' } },
  )
}

export const Route = createFileRoute('/api/collaboration/ticket')({
  server: {
    handlers: { GET: handler },
  },
})
