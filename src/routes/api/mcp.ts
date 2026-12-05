import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/api/mcp')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { handleMcpPost, realMcpHttpDeps } =
          await import('#/lib/mcp/http.server')

        return handleMcpPost(request, realMcpHttpDeps())
      },
      GET: async () => {
        const { handleMcpGet } = await import('#/lib/mcp/http.server')

        return handleMcpGet()
      },
      DELETE: async () => {
        const { handleMcpDelete } = await import('#/lib/mcp/http.server')

        return handleMcpDelete()
      },
    },
  },
})
