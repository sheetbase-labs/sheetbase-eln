import { createFileRoute } from '@tanstack/react-router'

import { eventStreamDeps } from '#/lib/provenance/event-stream-deps.server'
import { handleEventStream } from '#/lib/provenance/event-stream-requests.server'

export const Route = createFileRoute('/api/events_/stream')({
  server: {
    handlers: {
      GET: ({ request }: { request: Request }) =>
        handleEventStream(request, eventStreamDeps),
    },
  },
})
