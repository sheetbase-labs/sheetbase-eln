import { createFileRoute } from '@tanstack/react-router'

import { handleAgentPackage } from '#/lib/connectors/agent-package.server'

const handler = ({ request }: { request: Request }) =>
  handleAgentPackage(request)

export const Route = createFileRoute('/api/connectors/agent')({
  server: {
    handlers: { GET: handler, POST: handler },
  },
})
