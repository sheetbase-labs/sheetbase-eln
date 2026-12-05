import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/records/$recordId/evidence/$revisionId')(
  {
    beforeLoad: ({ params }) => {
      throw redirect({
        to: '/evidence/$revisionId',
        params: { revisionId: params.revisionId },
        replace: true,
      })
    },
  },
)
