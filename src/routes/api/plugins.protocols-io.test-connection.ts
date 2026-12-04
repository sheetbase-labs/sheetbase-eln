import { createFileRoute } from '@tanstack/react-router'

import { handleProtocolsIoConnection } from '#/lib/extensions/protocols-io-connection.server'

export const Route = createFileRoute(
  '/api/plugins/protocols-io/test-connection',
)({
  server: {
    handlers: {
      POST: ({ request }) => handleProtocolsIoConnection(request),
    },
  },
})
