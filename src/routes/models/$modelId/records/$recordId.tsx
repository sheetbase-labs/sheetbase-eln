import { createFileRoute, redirect } from '@tanstack/react-router'

// Registry entries and every other model's records share one record page.
// This address stays so saved links and old bookmarks still land on it.
export const Route = createFileRoute('/models/$modelId/records/$recordId')({
  beforeLoad: ({ params }) => {
    throw redirect({
      to: '/records/$recordId',
      params: { recordId: params.recordId },
      replace: true,
    })
  },
})
