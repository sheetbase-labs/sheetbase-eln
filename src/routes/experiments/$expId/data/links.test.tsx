import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { dropSharedReads } from '#/lib/data-client'
import { ExperimentBookings, LinksPanel } from '../-links-tab'

const bookings = vi.hoisted<{ rows: unknown[] }>(() => ({ rows: [] }))

const reads = vi.hoisted<{ urls: string[] }>(() => ({ urls: [] }))

for (const prop of ['offsetHeight', 'clientHeight'] as const) {
  Object.defineProperty(HTMLElement.prototype, prop, {
    configurable: true,
    get: () => 600,
  })
}

function renderInRouter(ui: ReactNode) {
  const root = createRootRoute({ component: () => <>{ui}</> })

  const router = createRouter({
    routeTree: root,
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })

  return render(<RouterProvider router={router} />)
}

vi.hoisted(() => {
  const transport: typeof fetch = async (input) => {
    const url = new URL(
      z
        .union([z.string(), z.instanceof(URL), z.instanceof(Request)])
        .transform((value) => {
          if (value instanceof URL) return value.toString()

          if (value instanceof Request) return value.url

          return value
        })
        .parse(input),
      'http://localhost',
    )

    reads.urls.push(`${url.pathname}${url.search}`)

    return new Response(
      JSON.stringify(
        url.pathname.endsWith('/calendar_bookings') ? bookings.rows : [],
      ),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )
  }

  vi.stubGlobal('fetch', transport)
})

function renderBookings() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  return renderInRouter(
    <QueryClientProvider client={client}>
      <ExperimentBookings expId="exp-1" />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  dropSharedReads()
  bookings.rows = []
  reads.urls = []
})

afterEach(cleanup)

describe('ExperimentBookings', () => {
  it('asks for this experiment’s live bookings only', async () => {
    renderBookings()
    await waitFor(() => expect(reads.urls).not.toHaveLength(0))
    const [read] = reads.urls
    expect(read).toContain('/calendar_bookings?')
    expect(read).toContain('linked_experiment_record_id=eq.exp-1')
    expect(read).toContain('cancelled_at=is.null')
  })

  it('lists a booking and offers a booking that returns to the experiment', async () => {
    bookings.rows = [
      {
        id: 'b-1',
        title: 'EXP-1 Titration',
        status: 'confirmed',
        starts_at: '2026-10-20T09:00:00.000Z',
      },
    ]
    renderBookings()
    expect(await screen.findByText('EXP-1 Titration')).toBeTruthy()
    const book = screen.getByRole('link', { name: 'Book an instrument' })
    expect(book.getAttribute('href')).toContain('experiment=exp-1')
    expect(decodeURIComponent(book.getAttribute('href') ?? '')).toContain(
      'returnTo=/experiments/exp-1/data/links',
    )
  })

  it('says so when nothing is booked', async () => {
    renderBookings()
    expect(await screen.findByText('No instrument booked')).toBeTruthy()
  })
})

describe('LinksPanel samples', () => {
  it('offers to link a sample even when none is linked yet', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    renderInRouter(
      <QueryClientProvider client={client}>
        <LinksPanel expId="exp-1" />
      </QueryClientProvider>,
    )
    expect(await screen.findByText('No samples linked')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Link a sample' })).toBeTruthy()
  })
})
