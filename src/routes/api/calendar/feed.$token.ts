import { createFileRoute } from '@tanstack/react-router'

import { handleFeedRequest } from '#/lib/calendar-feed.server'

export const Route = createFileRoute('/api/calendar/feed/$token')({
  server: {
    handlers: {
      GET: ({ params }: { params: { token: string } }) =>
        handleFeedRequest(params.token),
    },
  },
})
