import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/records/$recordId/')({
  beforeLoad: ({ params }) => {
    throw redirect({
      to: '/records/$recordId/notebook',
      params,
      search: true,
    })
  },
})
