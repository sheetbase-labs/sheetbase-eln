import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/experiments/$expId/review/')({
  beforeLoad: ({ params }) => {
    throw redirect({ to: '/experiments/$expId/review/submissions', params })
  },
})
