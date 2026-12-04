import { createFileRoute } from '@tanstack/react-router'

import { handleIntake } from '#/lib/connectors/intake-routes.server'

export const Route = createFileRoute('/api/connectors/intake')({
  server: {
    handlers: { POST: ({ request }) => handleIntake(request) },
  },
})
