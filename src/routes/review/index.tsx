import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/review/')({
  beforeLoad: () => {
    throw redirect({
      to: '/inbox',
      search: { tab: 'needs-action', type: 'reviews' },
      replace: true,
    })
  },
})
