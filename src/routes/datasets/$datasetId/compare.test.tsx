import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { notebookDataClient } from '#/lib/notebook-data'

import { Route } from './compare'

const CompareRoute = Route.options.component

if (!CompareRoute) throw new Error('the compare route declares no component')

type RpcArgument = string | number | boolean | null | undefined

const dataClient = vi.hoisted(() => ({
  list: vi.fn(),
  rpc: vi.fn(),
}))

const searchState = vi.hoisted<{
  current: { from?: string; to?: string }
}>(() => ({
  current: { from: 'v-1', to: 'v-2' },
}))

const TOTAL = 250

const versions = [
  { id: 'v-2', label: 'S-15', createdAt: '2026-09-25T10:11:00.000Z' },
  { id: 'v-1', label: 'S-14', createdAt: '2026-09-24T16:04:00.000Z' },
]

function page(offset: number) {
  const size = Math.min(100, Math.max(TOTAL - offset, 0))

  return {
    versionA: 'v-1',
    versionB: 'v-2',
    offset,
    limit: 100,
    counts: { added: TOTAL, removed: 0, changed: 0, flags: 0 },
    columns: [],
    rows: Array.from({ length: size }, (_, i) => ({
      rowId: `row-${offset + i}`,
      kind: 'added' as const,
      fields: [],
      flagFields: [],
    })),
  }
}

function renderRoute() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  const root = createRootRoute()

  const route = createRoute({
    getParentRoute: () => root,
    path: '/datasets/$datasetId/compare',
    validateSearch: Route.options.validateSearch,
    component: CompareRoute,
  })

  const params = new URLSearchParams()

  for (const [key, value] of Object.entries(searchState.current)) {
    params.set(key, value)
  }

  const router = createRouter({
    routeTree: root.addChildren([route]),
    history: createMemoryHistory({
      initialEntries: [`/datasets/ds-1/compare?${params.toString()}`],
    }),
    context: {},
  })

  return render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  searchState.current = { from: 'v-1', to: 'v-2' }
  vi.spyOn(notebookDataClient, 'list').mockImplementation(dataClient.list)
  vi.spyOn(notebookDataClient, 'rpc').mockImplementation(dataClient.rpc)
  dataClient.rpc.mockImplementation(
    (name: string, args: Readonly<Record<string, RpcArgument>>) => {
      if (name === 'dataset_version_list') return Promise.resolve(versions)

      if (name === 'compare_dataset_versions') {
        return Promise.resolve(page(Number(args.p_offset ?? 0)))
      }

      return Promise.resolve([])
    },
  )
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.restoreAllMocks()
})

describe('dataset compare route paging', () => {
  it('loads the first 100 changes and pages through the rest on demand', async () => {
    const user = userEvent.setup()
    renderRoute()

    const loadMore = await screen.findByRole('button', {
      name: /Load more/,
    })

    expect(dataClient.rpc).toHaveBeenCalledWith(
      'compare_dataset_versions',
      expect.objectContaining({ p_limit: 100, p_offset: 0 }),
    )

    await user.click(loadMore)
    await waitFor(() =>
      expect(dataClient.rpc).toHaveBeenCalledWith(
        'compare_dataset_versions',
        expect.objectContaining({ p_limit: 100, p_offset: 100 }),
      ),
    )
    await user.click(await screen.findByRole('button', { name: /Load more/ }))
    await waitFor(() =>
      expect(dataClient.rpc).toHaveBeenCalledWith(
        'compare_dataset_versions',
        expect.objectContaining({ p_limit: 100, p_offset: 200 }),
      ),
    )
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /Load more/ })).toBeNull(),
    )
  })

  it('shows no differences and no paging for identical snapshots', async () => {
    dataClient.rpc.mockImplementation((name: string) => {
      if (name === 'dataset_version_list') return Promise.resolve(versions)

      if (name === 'compare_dataset_versions') {
        return Promise.resolve({
          versionA: 'v-1',
          versionB: 'v-2',
          offset: 0,
          limit: 100,
          counts: { added: 0, removed: 0, changed: 0, flags: 0 },
          columns: [],
          rows: [],
        })
      }

      return Promise.resolve([])
    })
    renderRoute()

    await screen.findByText('No differences between these snapshots')
    expect(screen.queryByRole('button', { name: /Load more/ })).toBeNull()
  })

  it('does not report an empty comparison or zero counts before the diff loads', async () => {
    dataClient.rpc.mockImplementation((name: string) => {
      if (name === 'dataset_version_list') return Promise.resolve(versions)

      return new Promise(() => {})
    })
    renderRoute()

    await screen.findByText('Loading the comparison…')
    expect(
      screen.queryByText('No differences between these snapshots'),
    ).toBeNull()

    expect(screen.queryAllByText('—')).toHaveLength(5)
  })

  it('compares two different snapshots when the URL asks for the same one twice', async () => {
    searchState.current = { from: 'v-2', to: 'v-2' }
    renderRoute()

    await waitFor(() =>
      expect(dataClient.rpc).toHaveBeenCalledWith(
        'compare_dataset_versions',
        expect.objectContaining({ p_version_a: 'v-1', p_version_b: 'v-2' }),
      ),
    )

    const toSelect = screen.getByLabelText<HTMLSelectElement>('To snapshot')
    expect([...toSelect.options].map((option) => option.value)).not.toContain(
      'v-1',
    )
    const fromSelect = screen.getByLabelText<HTMLSelectElement>('From snapshot')
    expect([...fromSelect.options].map((option) => option.value)).not.toContain(
      'v-2',
    )
  })
})
