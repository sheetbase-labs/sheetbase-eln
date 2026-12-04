import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/experiments/$expId/data/')({
  beforeLoad: ({ params }) => {
    throw redirect({ to: '/experiments/$expId/data/datasets', params })
  },
})
