import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'

import type { WorkItemWire } from '#/lib/work-items/data'
import { Toaster } from '#/components/ui/sonner'

let inbox: WorkItemWire[] = []

const transport = vi.fn<typeof fetch>(async () => Response.json(inbox))

vi.stubGlobal('fetch', transport)

const { failedChecksOf, fetchReviewQueueFacts, roundOf, useOpenNextReview } =
  await import('./review-queue')

const { dropSharedReads } = await import('#/lib/data-client')

afterEach(() => {
  cleanup()
  dropSharedReads()
  transport.mockClear()
  inbox = []
})

afterAll(() => vi.unstubAllGlobals())

function listingClient(rows: Record<string, readonly unknown[]>) {
  return {
    list: async <T,>(resource: string): Promise<T[]> =>
      // SAFETY: the test hands each resource rows shaped like its wire type.
      (rows[resource] ?? []) as T[],
  }
}

describe('roundOf', () => {
  const submissions = [
    { revision_id: 'rev-2', submitted_at: '2026-11-27T09:00:00Z' },
    { revision_id: 'rev-1', submitted_at: '2026-11-20T09:00:00Z' },
  ]

  it('counts the record’s submissions oldest first', () => {
    expect(roundOf(submissions, 'rev-1')).toBe(1)
    expect(roundOf(submissions, 'rev-2')).toBe(2)
  })

  it('reads a submission it cannot find as the first round', () => {
    expect(roundOf(submissions, 'rev-x')).toBe(1)
  })
})

describe('failedChecksOf', () => {
  const run = {
    revision_id: 'rev-1',
    run_at: '2026-11-27T09:00:00Z',
    blocking_failure_count: 1,
    warning_failure_count: 1,
  }

  it('is zero without a run and for a run that passed', () => {
    expect(failedChecksOf(undefined)).toBe(0)
    expect(failedChecksOf({ ...run, overall_status: 'pass' })).toBe(0)
  })

  it('adds blocking and warning failures', () => {
    expect(failedChecksOf({ ...run, overall_status: 'fail' })).toBe(2)
  })
})

describe('fetchReviewQueueFacts', () => {
  it('says who sent each review, which round it is and how its checks went', async () => {
    const client = listingClient({
      review_submissions: [
        {
          record_id: 'rec-1',
          revision_id: 'rev-1',
          submitted_by_user_id: 'user-a',
          submitted_at: '2026-11-20T09:00:00Z',
        },
        {
          record_id: 'rec-1',
          revision_id: 'rev-2',
          submitted_by_user_id: 'user-a',
          submitted_at: '2026-11-27T09:00:00Z',
        },
        {
          record_id: 'rec-2',
          revision_id: 'rev-3',
          submitted_by_user_id: 'user-b',
          submitted_at: '2026-11-26T09:00:00Z',
        },
      ],
      review_check_results: [
        {
          revision_id: 'rev-2',
          overall_status: 'pass',
          blocking_failure_count: 0,
          warning_failure_count: 0,
          run_at: '2026-11-27T10:00:00Z',
        },
        {
          revision_id: 'rev-2',
          overall_status: 'fail',
          blocking_failure_count: 1,
          warning_failure_count: 0,
          run_at: '2026-11-27T09:30:00Z',
        },
        {
          revision_id: 'rev-3',
          overall_status: 'fail',
          blocking_failure_count: 1,
          warning_failure_count: 0,
          run_at: '2026-11-26T10:00:00Z',
        },
      ],
    })

    const facts = await fetchReviewQueueFacts(client, [
      { recordId: 'rec-1', revisionId: 'rev-2' },
      { recordId: 'rec-2', revisionId: 'rev-3' },
    ])

    expect(facts.get('rev-2')).toEqual({
      submittedBy: 'user-a',
      submittedAt: '2026-11-27T09:00:00Z',
      round: 2,
      failedChecks: 0,
      checked: true,
    })

    expect(facts.get('rev-3')).toMatchObject({
      submittedBy: 'user-b',
      round: 1,
      failedChecks: 1,
    })
  })

  it('reads nothing when no review is listed', async () => {
    const client = listingClient({})
    const list = vi.spyOn(client, 'list')

    const facts = await fetchReviewQueueFacts(client, [])

    expect(facts.size).toBe(0)
    expect(list).not.toHaveBeenCalled()
  })
})

function waiting(revisionId: string, identifier: string): WorkItemWire {
  return {
    kind: 'review_requested',
    record_id: `record-${identifier}`,
    identifier,
    title: 'T',
    project_id: null,
    reason: '',
    due_at: null,
    state: 'needs_action',
    created_at: null,
    revision_id: revisionId,
  }
}

type OpenNext = ReturnType<typeof useOpenNextReview>

async function renderOpenNext() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  let openNext: OpenNext | undefined

  const root = createRootRoute({ component: Outlet })

  const index = createRoute({
    getParentRoute: () => root,
    path: '/',
    component: () => {
      openNext = useOpenNextReview()

      return <p>Start</p>
    },
  })

  const review = createRoute({
    getParentRoute: () => root,
    path: '/review/$revisionId',
    component: () => <p>Review</p>,
  })

  const inboxRoute = createRoute({
    getParentRoute: () => root,
    path: '/inbox',
    component: () => <p>Inbox</p>,
  })

  const router = createRouter({
    routeTree: root.addChildren([index, review, inboxRoute]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })

  await router.load()
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
      <Toaster />
    </QueryClientProvider>,
  )
  await waitFor(() => expect(openNext).toBeDefined())

  return {
    client,
    router,
    open: async (...args: Parameters<OpenNext>) => {
      await act(async () => {
        await openNext?.(...args)
      })
    },
  }
}

describe('useOpenNextReview', () => {
  it('opens the next review waiting and says what was decided', async () => {
    inbox = [waiting('rev-now', 'EXP-1'), waiting('rev-next', 'EXP-2')]

    const { router, open } = await renderOpenNext()

    await open({
      revisionId: 'rev-now',
      decision: 'approved',
      identifier: 'EXP-1',
    })

    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/review/rev-next'),
    )
    expect(await screen.findByText('Approved EXP-1. Next: EXP-2')).toBeTruthy()
  })

  it('refreshes the reviews on Home, which may be where it was decided', async () => {
    inbox = [waiting('rev-now', 'EXP-1'), waiting('rev-next', 'EXP-2')]

    const { client, open } = await renderOpenNext()
    const home = ['home-reviews', 'ws-1', 'me']
    client.setQueryData(home, [{ id: 's1' }])

    await open({ revisionId: 'rev-now', decision: 'returned' })

    expect(client.getQueryState(home)?.isInvalidated).toBe(true)
  })

  it('stays on the decided review when nothing else is to decide', async () => {
    inbox = [waiting('rev-now', 'EXP-1')]

    const { router, open } = await renderOpenNext()

    await open({ revisionId: 'rev-now', decision: 'returned' })

    expect(
      await screen.findByText('Sent back. No more reviews to decide'),
    ).toBeTruthy()
    expect(router.state.location.pathname).toBe('/')
  })

  it('does not jump to a record that is only waiting for a signature', async () => {
    inbox = [
      waiting('rev-now', 'EXP-1'),
      { ...waiting('rev-sign', 'EXP-2'), kind: 'approval_unsigned' },
    ]

    const { router, open } = await renderOpenNext()

    await open({
      revisionId: 'rev-now',
      decision: 'returned',
      identifier: 'EXP-1',
    })

    expect(
      await screen.findByText('Sent back EXP-1. No more reviews to decide'),
    ).toBeTruthy()
    expect(router.state.location.pathname).toBe('/')
  })

  it('still goes on when the Inbox cannot be read', async () => {
    transport.mockResolvedValueOnce(
      Response.json(
        { error: { code: 'denied', message: 'denied' } },
        { status: 403 },
      ),
    )

    const { router, open } = await renderOpenNext()

    await open({ revisionId: 'rev-now', decision: 'rejected' })

    expect(router.state.location.pathname).toBe('/')
  })
})
