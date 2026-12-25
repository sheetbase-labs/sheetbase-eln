import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { notebookDataClient } from '#/lib/notebook-data'

import { Route } from './experiments'

interface ExperimentsSearch {
  tab?: string
  q?: string
  project?: string
  older?: boolean
  group?: 'project' | 'owner'
}

const router = vi.hoisted<{ search: ExperimentsSearch }>(() => ({ search: {} }))

const dataClient = { list: vi.fn(), count: vi.fn(), rpc: vi.fn() }

function renderList() {
  const ExperimentsRoute = Route.options.component

  if (!ExperimentsRoute)
    throw new Error('the experiments route declares no component')

  const root = createRootRoute()

  const route = createRoute({
    getParentRoute: () => root,
    path: '/experiments',
    validateSearch: Route.options.validateSearch,
    component: ExperimentsRoute,
  })

  const record = createRoute({
    getParentRoute: () => root,
    path: '/experiments/$expId',
    component: () => null,
  })

  const params = new URLSearchParams()

  for (const [key, value] of Object.entries(router.search)) {
    if (value !== undefined) params.set(key, String(value))
  }

  const suffix = params.size ? `?${params.toString()}` : ''

  const instance = createRouter({
    routeTree: root.addChildren([route, record]),
    history: createMemoryHistory({
      initialEntries: [`/experiments${suffix}`],
    }),
    context: {
      context: {
        user: { id: 'user-gp', name: 'Gareth P.' },
        workspace: { id: 'ws-1', role: 'admin' },
      },
    },
  })

  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RouterProvider router={instance} />
    </QueryClientProvider>,
  )

  return instance
}

beforeEach(() => {
  router.search = {}
  vi.spyOn(notebookDataClient, 'list').mockImplementation(dataClient.list)
  vi.spyOn(notebookDataClient, 'count').mockImplementation(dataClient.count)
  vi.spyOn(notebookDataClient, 'rpc').mockImplementation(dataClient.rpc)
  dataClient.list.mockResolvedValue([])
  dataClient.count.mockResolvedValue(0)
  dataClient.rpc.mockImplementation(async (name: string) => {
    if (name === 'my_project_permissions')
      return [
        {
          project_id: '00000000-0000-4000-8000-000000000001',
          access_level: 'owner',
          can_view: true,
          can_edit: true,
          can_review: false,
          can_manage: true,
          client_portal: false,
        },
      ]

    return undefined
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

describe('experiments list rows', () => {
  it('opens the experiment when its row is clicked', async () => {
    dataClient.list.mockResolvedValue([
      {
        id: 'exp-uuid-1',
        identifier: 'EXP-0001',
        title: 'AAV9 titration',
        project_id: '00000000-0000-4000-8000-000000000001',
        created_by_user_id: 'user-gp',
        status: 'draft',
        created_at: '2026-10-13T00:00:00.000Z',
        updated_at: '2026-10-14T00:00:00.000Z',
      },
    ])

    const instance = renderList()

    const row = await waitFor(() => {
      const found = within(screen.getByRole('table', { name: 'Experiments' }))
        .getByText('AAV9 titration')
        .closest('tr')

      expect(found).not.toBeNull()

      return found
    })

    fireEvent.click(row!)

    await waitFor(() =>
      expect(instance.state.location.pathname).toBe('/experiments/exp-uuid-1'),
    )
  })
})

describe('experiments list empty state', () => {
  it('says what an experiment is in a lab that has none', async () => {
    router.search = { tab: 'all' }
    renderList()

    expect(await screen.findByText('No experiments yet')).toBeDefined()
    expect(
      screen.getByText('An experiment is a notebook for one piece of work.'),
    ).toBeDefined()
  })

  it('says it couldn’t load, and never that the lab is empty, when the read fails', async () => {
    router.search = { tab: 'all' }
    dataClient.list.mockRejectedValue(new Error('offline'))
    dataClient.count.mockRejectedValue(new Error('offline'))
    renderList()

    expect(await screen.findByText('Couldn’t load experiments')).toBeDefined()
    expect(screen.queryByText(/^No .*experiments/)).toBeNull()
  })

  it('names the view it is empty of', async () => {
    router.search = { tab: 'drafts' }
    dataClient.list.mockImplementation(async (table: string) =>
      table === 'rpc/experiment_tab_counts'
        ? [{ status: 'in_progress', archived: false, total: 3, mine: 0 }]
        : [],
    )
    renderList()

    await waitFor(() =>
      expect(screen.getByText('No draft experiments')).toBeDefined(),
    )
    expect(screen.queryByText(/No drafts experiments/)).toBeNull()
  })
})

describe('experiments header reflows at 400 % zoom (QA4-zoom-experiments)', () => {
  it('lets the title give way rather than pushing the action off the column', async () => {
    renderList()

    const title = await screen.findByText('Experiments', { selector: 'h1' })
    const row = title.parentElement

    expect(row).not.toBeNull()

    expect(title.className).toContain('max-md:min-w-0')
    expect(title.className).toContain('max-md:truncate')

    const actions = row!.querySelector('[data-list-actions]')

    expect(actions).not.toBeNull()

    expect(screen.queryByText('New experiment')).toBeNull()
  })
})
