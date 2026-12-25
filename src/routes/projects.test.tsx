import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import { Toaster } from '#/components/ui/sonner'
import { Route } from './projects'

const context = {
  user: { id: 'user-1', name: 'Gareth P.' },
  workspace: { id: 'ws-1', role: 'owner' },
}

const harness = vi.hoisted(() => {
  const calls: Array<{ path: string; body: unknown }> = []
  let stalled = false
  let releaseStall: (() => void) | null = null

  const state = {
    get stalled() {
      return stalled
    },
    set stalled(value: boolean) {
      stalled = value
    },
    get releaseStall() {
      return releaseStall
    },
    set releaseStall(value: (() => void) | null) {
      releaseStall = value
    },
    calls,
  }

  const fetchStub = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(
      new URL(
        input instanceof Request ? input.url : input.toString(),
        'http://localhost',
      ),
      init,
    )

    const path = new URL(request.url).pathname
    const text = await request.text()
    const body: unknown = text ? JSON.parse(text) : null

    state.calls.push({ path, body })

    if (path === '/api/db/rpc/project_list_summary') {
      if (state.stalled)
        return new Promise<Response>((_resolve, reject) => {
          state.releaseStall = () => reject(new Error('offline'))
        })

      return Response.json([])
    }

    if (path === '/api/db/clients') return Response.json([])

    if (path === '/api/db/rpc/workspace_members_list') return Response.json([])

    if (path === '/api/db/rpc/create_project')
      return Response.json({ id: 'project-1', revision: '1' })

    return Response.json([])
  }

  vi.stubGlobal('fetch', fetchStub)

  return state
})

afterAll(() => vi.unstubAllGlobals())

afterEach(cleanup)

beforeEach(() => {
  harness.stalled = false
  harness.releaseStall = null
  harness.calls.length = 0
})

function renderRoute() {
  const Component = Route.options.component

  if (!Component) throw new Error('Projects route component required')

  const root = createRootRoute()

  const projects = createRoute({
    getParentRoute: () => root,
    path: '/projects',
    validateSearch: Route.options.validateSearch,
    component: Component,
  })

  const project = createRoute({
    getParentRoute: () => root,
    path: '/projects/$projectId',
    component: () => null,
  })

  const router = createRouter({
    routeTree: root.addChildren([projects, project]),
    history: createMemoryHistory({ initialEntries: ['/projects'] }),
    context: { context },
  })

  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RouterProvider router={router} />
      <Toaster />
    </QueryClientProvider>,
  )

  return router
}

describe('projects route', () => {
  it('turns a stalled project read into a stated failure the page can retry', async () => {
    vi.useFakeTimers()

    try {
      harness.stalled = true
      renderRoute()
      await act(async () => {
        await Promise.resolve()
      })
      expect(screen.getByRole('status')).toBeTruthy()

      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000)
      })
    } finally {
      vi.useRealTimers()
    }

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/didn’t answer within 15 s/)

    harness.stalled = false
    harness.releaseStall?.()
    await act(async () => {
      screen.getByRole('button', { name: 'Try again' }).click()
    })
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })

  it('confirms a successful create and lands on the new project', async () => {
    const user = userEvent.setup()
    const router = renderRoute()

    await user.click(await screen.findByRole('button', { name: 'New project' }))
    await user.type(await screen.findByLabelText(/^Name/), 'QA2 probe')
    await user.click(screen.getByRole('button', { name: 'Create project' }))

    expect(await screen.findByText('Project “QA2 probe” created')).toBeTruthy()

    const create = harness.calls.find(
      (call) => call.path === '/api/db/rpc/create_project',
    )

    expect(create?.body).toMatchObject({ p_title: 'QA2 probe' })
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/projects/project-1'),
    )
  })
})
