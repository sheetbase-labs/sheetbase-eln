import { createFileRoute } from '@tanstack/react-router'

import { handlePluginInstall } from '#/lib/extensions/install.server'

export const Route = createFileRoute('/api/plugins/install')({
  server: {
    handlers: { POST: ({ request }) => handlePluginInstall(request) },
  },
})
