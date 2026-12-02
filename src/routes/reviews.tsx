import { createFileRoute, redirect } from '@tanstack/react-router'

/**
 * `/reviews` is the plural people type or bookmark for "what is waiting for my
 * review". It has no page of its own, so it opens the Inbox filtered to
 * reviews, the same place `/review` goes, rather than the not-found screen.
 */
export const Route = createFileRoute('/reviews')({
  beforeLoad: () => {
    throw redirect({
      to: '/inbox',
      search: { tab: 'needs-action', type: 'reviews' },
      replace: true,
    })
  },
})
