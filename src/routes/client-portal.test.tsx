import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { cleanup, render, screen, within } from '@testing-library/react'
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

import * as clientPortal from '#/lib/client-portal'

import { Route } from './client-portal'

const ClientPortalRoute = Route.options.component

if (!ClientPortalRoute)
  throw new Error('the client portal route declares no component')

const portal = vi.hoisted(() => ({
  fetchClientPortalIdentity: vi.fn(),
  fetchClientPortalMessages: vi.fn(),
  fetchClientPortalMilestones: vi.fn(),
  fetchClientPortalProjects: vi.fn(),
  fetchClientPortalRecords: vi.fn(),
  fetchClientPortalReports: vi.fn(),
  postClientPortalMessage: vi.fn(),
}))

const auth = vi.hoisted(() => {
  const state = { signOutOk: true, originalFetch: globalThis.fetch }

  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = new URL(
      input instanceof Request ? input.url : String(input),
      'http://localhost',
    )

    if (!url.pathname.endsWith('/sign-out'))
      return new Response('not found', { status: 404 })

    return state.signOutOk
      ? Response.json({ success: true })
      : new Response('refused', { status: 500 })
  })

  return state
})

interface PortalSearchState {
  value: { tab?: string }
}

const search = vi.hoisted(() => {
  const state: PortalSearchState = { value: {} }

  return state
})

const routeContext = vi.hoisted(() => ({
  value: {
    workspace: { id: 'ws-1', name: 'Process Development', role: 'viewer' },
    user: { id: 'user-1', name: 'Sam Lee' },
  },
}))

function renderPortal() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  const clear = vi.spyOn(client, 'clear')

  const tab = search.value.tab

  const root = createRootRoute()

  const route = createRoute({
    getParentRoute: () => root,
    path: '/client-portal',
    component: ClientPortalRoute,
  })

  const signIn = createRoute({
    getParentRoute: () => root,
    path: '/sign-in',
    component: () => null,
  })

  const router = createRouter({
    routeTree: root.addChildren([route, signIn]),
    history: createMemoryHistory({
      initialEntries: [tab ? `/client-portal?tab=${tab}` : '/client-portal'],
    }),
    context: { context: routeContext.value, queryClient: client },
  })

  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )

  return { router, clear }
}

beforeEach(() => {
  auth.signOutOk = true
  search.value = {}
  routeContext.value.workspace = {
    id: 'ws-1',
    name: 'Process Development',
    role: 'viewer',
  }
  portal.fetchClientPortalIdentity.mockResolvedValue(null)
  portal.fetchClientPortalMessages.mockResolvedValue([])
  portal.fetchClientPortalMilestones.mockResolvedValue([])
  portal.fetchClientPortalProjects.mockResolvedValue([])
  portal.fetchClientPortalRecords.mockResolvedValue([])
  portal.fetchClientPortalReports.mockResolvedValue([])
  vi.spyOn(clientPortal, 'fetchClientPortalIdentity').mockImplementation(
    portal.fetchClientPortalIdentity,
  )
  vi.spyOn(clientPortal, 'fetchClientPortalMessages').mockImplementation(
    portal.fetchClientPortalMessages,
  )
  vi.spyOn(clientPortal, 'fetchClientPortalMilestones').mockImplementation(
    portal.fetchClientPortalMilestones,
  )
  vi.spyOn(clientPortal, 'fetchClientPortalProjects').mockImplementation(
    portal.fetchClientPortalProjects,
  )
  vi.spyOn(clientPortal, 'fetchClientPortalRecords').mockImplementation(
    portal.fetchClientPortalRecords,
  )
  vi.spyOn(clientPortal, 'fetchClientPortalReports').mockImplementation(
    portal.fetchClientPortalReports,
  )
  vi.spyOn(clientPortal, 'postClientPortalMessage').mockImplementation(
    portal.postClientPortalMessage,
  )
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

afterAll(() => {
  vi.stubGlobal('fetch', auth.originalFetch)
})

describe('client portal sign-out', () => {
  it('ends the session, clears the cache and returns to sign-in', async () => {
    const user = userEvent.setup()
    const { router, clear } = renderPortal()
    await user.click(await screen.findByRole('button', { name: 'Sign out' }))
    await vi.waitFor(() =>
      expect(router.state.location.pathname).toBe('/sign-in'),
    )
    expect(router.state.location.search).toMatchObject({ state: 'signed-out' })
    expect(clear).toHaveBeenCalled()
  })

  it('says so when the sign-out is not confirmed and stays on the page', async () => {
    auth.signOutOk = false
    const user = userEvent.setup()
    const { router } = renderPortal()
    await user.click(await screen.findByRole('button', { name: 'Sign out' }))
    expect((await screen.findByRole('alert')).textContent).toContain(
      'could not be confirmed',
    )
    expect(router.state.location.pathname).toBe('/client-portal')
  })
})

describe('client portal', () => {
  it('opens the section the URL names', async () => {
    search.value = { tab: 'messages' }
    portal.fetchClientPortalIdentity.mockResolvedValue({ clientCode: 'ACME' })
    renderPortal()

    expect(await screen.findByLabelText('Message your CDMO team')).toBeTruthy()
    expect(screen.queryByText('No shared projects yet')).toBeNull()
  })

  it('offers Reply to a client account only', async () => {
    search.value = { tab: 'messages' }
    portal.fetchClientPortalIdentity.mockResolvedValue({ clientCode: 'ACME' })
    renderPortal()

    await screen.findByLabelText('Message your CDMO team')
    expect(screen.getByRole('button', { name: 'Reply' })).toBeTruthy()

    cleanup()
    portal.fetchClientPortalIdentity.mockResolvedValue(null)
    renderPortal()

    expect(
      await screen.findByText('Messaging is for client portal accounts.', {
        exact: false,
      }),
    ).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Reply' })).toBeNull()
  })

  it('records the chosen section in the URL', async () => {
    const user = userEvent.setup()
    const { router } = renderPortal()

    const nav = await screen.findByRole('navigation', { name: 'Portal' })
    await user.click(within(nav).getByRole('button', { name: 'Messages' }))

    await vi.waitFor(() =>
      expect(router.state.location.search).toMatchObject({ tab: 'messages' }),
    )
  })

  it('names the viewer’s own role and marks the page as a client-view preview', async () => {
    routeContext.value.workspace = {
      id: 'ws-1',
      name: 'Process Development',
      role: 'owner',
    }
    renderPortal()

    expect(await screen.findAllByText('Client view preview')).toHaveLength(2)
    expect(screen.queryByText('Client viewer')).toBeNull()
    expect(screen.getByText('Owner')).toBeTruthy()
    expect(screen.getByText(/preview of the client view/i)).toBeTruthy()
  })

  it('states the client viewer role for a client account', async () => {
    routeContext.value.workspace = {
      id: 'ws-1',
      name: 'Process Development',
      role: 'client_viewer',
    }
    portal.fetchClientPortalIdentity.mockResolvedValue({ clientCode: 'ACME' })
    renderPortal()

    expect(await screen.findByText('Your access')).toBeTruthy()
    expect(screen.getByText('Client viewer')).toBeTruthy()
    expect(screen.queryByText('Client view preview')).toBeNull()
  })

  it('names the page with the topbar H1 above the section headings', async () => {
    renderPortal()

    const page = await screen.findByRole('heading', { level: 1 })
    expect(page.textContent).toBe('Client portal')
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(
      await screen.findByRole('heading', {
        level: 2,
        name: 'No shared projects yet',
      }),
    ).toBeTruthy()
  })
})
