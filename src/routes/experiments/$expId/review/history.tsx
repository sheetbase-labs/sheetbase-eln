import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/experiments/$expId/review/history')({
  beforeLoad: ({ params }) => {
    throw redirect({ to: '/experiments/$expId/history', params })
  },
})
