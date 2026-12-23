import { createFileRoute } from '@tanstack/react-router'

import {
  handlePluginDevInstall,
  handlePluginDevStatus,
} from '#/lib/extensions/dev-link.server'

export const Route = createFileRoute('/api/plugins/dev')({
  server: {
    handlers: {
      POST: ({ request }) => handlePluginDevInstall(request),
      GET: ({ request }) => handlePluginDevStatus(request),
    },
  },
})
