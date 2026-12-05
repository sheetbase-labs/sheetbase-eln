import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router'
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ExperimentFiles } from './-files-tab'
import { ExperimentSamples } from './-samples-tab'

const reads = vi.hoisted(() => {
  const urls: string[] = []
  let rows: (url: URL) => unknown[] = () => []

  vi.stubGlobal(
    'fetch',
    async (input: RequestInfo | URL): Promise<Response> => {
      const url = new URL(
        input instanceof Request ? input.url : String(input),
        'http://localhost',
      )

      urls.push(url.pathname)

      return Response.json(rows(url))
    },
  )

  return {
    urls,
    respond: (next: (url: URL) => unknown[]) => void (rows = next),
  }
})

for (const prop of ['offsetHeight', 'clientHeight'] as const) {
  Object.defineProperty(HTMLElement.prototype, prop, {
    configurable: true,
    get: () => 600,
  })
}

function renderTab(node: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  const root = createRootRoute({ component: () => <>{node}</> })

  const router = createRouter({
    routeTree: root,
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })

  return render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  reads.urls.length = 0
  reads.respond(() => [])
})

afterEach(cleanup)

describe('ExperimentSamples', () => {
  it('lists each sample with its parent and volume', async () => {
    reads.respond((url) => {
      if (
        url.pathname.endsWith('/record_links') &&
        url.search.includes('source_record_id=eq.')
      ) {
        return [
          { id: 'l1', target_kind: 'sample', target_record_id: 's1' },
          { id: 'l2', target_kind: 'sample', target_record_id: 's2' },
        ]
      }

      if (url.pathname.endsWith('/record_links')) {
        return [
          {
            source_record_id: 's1',
            target_record_id: 's2',
            link_metadata: { relation: 'aliquot' },
          },
        ]
      }

      if (url.pathname.endsWith('/records')) {
        return [
          {
            id: 's1',
            identifier: 'SMP-1',
            title: 'Feed',
            status: 'active',
            properties: { quantity: 4600 },
          },
          {
            id: 's2',
            identifier: 'SMP-2',
            title: 'Filtrate',
            status: 'active',
            properties: { quantity: 15 },
          },
        ]
      }

      return []
    })
    renderTab(<ExperimentSamples expId="exp-1" />)
    expect(await screen.findAllByText('SMP-2')).not.toHaveLength(0)
    expect(screen.getAllByText('4,600')).not.toHaveLength(0)
    expect(screen.getAllByText('15.0')).not.toHaveLength(0)
  })
})

describe('ExperimentFiles', () => {
  it('shows the empty state when the experiment has no files', async () => {
    reads.respond(() => [])
    renderTab(<ExperimentFiles expId="exp-1" />)
    expect(await screen.findAllByText(/file/i)).not.toHaveLength(0)
  })
})
