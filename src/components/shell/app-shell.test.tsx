import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterContextProvider,
} from '@tanstack/react-router'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { UserEvent } from '@testing-library/user-event'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import { AppShell } from './app-shell'
import { getShellCounts } from '#/lib/shell-counts.server'
import type { ShellCountClient } from '#/lib/shell-counts.server'
import type { DataClient } from '#/lib/data-client'
import type { JsonObject } from '#/lib/workspace-admin'
import type { UserPreferences } from '#/lib/user-preferences'
import type { Notification } from '#/components/types'
import { registerWorkspaceLeave } from '#/components/workspace/workspace-navigation'

const signOut = vi.fn<
  () => Promise<{
    data?: { success?: boolean } | null
    error?: { message?: string } | null
  }>
>()

let preferences: UserPreferences | null | Promise<UserPreferences | null> = null
let notificationsFail = false
let switchReject = false

interface PreferenceWire {
  appearance: UserPreferences['appearance']
  nav_collapsed: boolean
  nav_folded: string[]
}

interface ProfileWire {
  initials: string
  job_title: string
}

const list = vi.fn(
  async (resource: string): Promise<Array<PreferenceWire | ProfileWire>> => {
    if (resource === 'user_preferences') {
      const value = await preferences

      return value
        ? [
            {
              appearance: value.appearance,
              nav_collapsed: value.navCollapsed,
              nav_folded: value.navFolded,
            },
          ]
        : []
    }

    if (resource === 'rpc/my_profile')
      return [{ initials: 'GP', job_title: 'Scientist' }]

    return []
  },
)

const rpc = vi.fn(
  async (name: string, _args: JsonObject): Promise<number | null> => {
    if (name === 'mark_notifications_read') {
      if (notificationsFail) throw new Error('offline')

      return 1
    }

    if (name === 'set_active_workspace' && switchReject)
      throw new Error('denied')

    return null
  },
)

const client: DataClient = {
  // SAFETY: the fixture list is the wire row array the caller's T names.
  list: async <T,>(resource: string) => (await list(resource)) as T[],
  // SAFETY: the fixture RPC value is the JSON answer the caller's T names.
  rpc: async <T,>(name: string, args: JsonObject) =>
    (await rpc(name, args)) as T,
  count: async () => 0,
  // SAFETY: every write in this suite is unused; the empty wire value is the result type T.
  insert: async <T,>() => ({}) as T,
  // SAFETY: every write in this suite is unused; the empty row list is the result type T[].
  patch: async <T,>() => [] as T[],
  remove: async () => [],
}

const routerPath = { current: '/' }

beforeEach(() => {
  vi.clearAllMocks()
  preferences = null
  notificationsFail = false
  switchReject = false
  localStorage.clear()
  signOut.mockResolvedValue({ data: { success: true }, error: null })
})

beforeAll(() => {
  Object.defineProperty(window.navigator, 'platform', {
    value: 'MacIntel',
    configurable: true,
  })
})

afterAll(() => {
  Reflect.deleteProperty(window.navigator, 'platform')
})

afterEach(cleanup)

function renderShell(
  overrides: Partial<React.ComponentProps<typeof AppShell>['data']> = {},
  children: React.ReactNode = <p>Content</p>,
) {
  const queryClient = new QueryClient()
  const cancelQueries = vi.spyOn(queryClient, 'cancelQueries')
  const clear = vi.spyOn(queryClient, 'clear')

  const root = createRootRoute()

  const splat = createRoute({
    getParentRoute: () => root,
    path: '$',
    component: () => null,
  })

  const signIn = createRoute({
    getParentRoute: () => root,
    path: '/sign-in',
    component: () => null,
  })

  const router = createRouter({
    routeTree: root.addChildren([splat, signIn]),
    history: createMemoryHistory({ initialEntries: [routerPath.current] }),
    context: { queryClient },
  })

  const navigate = vi.spyOn(router, 'navigate')
  const invalidate = vi.spyOn(router, 'invalidate')

  const result = render(
    <RouterContextProvider router={router}>
      <QueryClientProvider client={queryClient}>
        <AppShell
          data={{
            me: {
              id: 'u-1',
              name: 'Gareth P.',
              initials: 'GP',
              role: 'Member',
            },
            notifications: [],
            pinned: [],
            counts: { inbox: '3', datasets: '2', pipelines: '1' },
            workspace: { id: 'ws-1', name: 'Process Development' },
            workspaces: [
              { id: 'ws-1', name: 'Process Development' },
              { id: 'ws-2', name: 'Analytical' },
            ],
            ...overrides,
          }}
          client={client}
          signOutRequest={signOut}
        >
          {children}
        </AppShell>
      </QueryClientProvider>
    </RouterContextProvider>,
  )

  return {
    ...result,
    router,
    queryClient,
    navigate,
    invalidate,
    cancelQueries,
    clear,
  }
}

function notification(overrides: Partial<Notification> = {}): Notification {
  return {
    id: 'n-1',
    to: { kind: 'review', id: 'rec-1' },
    unread: true,
    html: 'Review requested',
    when: '5m',
    ...overrides,
  }
}

const PIN = {
  kind: 'project',
  id: 'p-1',
  name: 'Assay development',
  page: 'projects',
  to: '/projects/p-1',
}

function fullSwitch(): HTMLElement {
  return within(
    document.querySelector<HTMLElement>('nav[class*="w-nav"]')!,
  ).getByRole('button', { name: 'Switch workspace' })
}

describe('v3 AppShell navigation (SHELL-01)', () => {
  it('renders every destination as a focusable link', () => {
    renderShell()

    for (const label of ['Home', 'Inbox', 'Schedule', 'Projects', 'Samples']) {
      const links = screen.getAllByRole('link', { name: label })
      expect(links.length).toBeGreaterThan(0)
      expect(links[0].tagName).toBe('A')
      expect(links[0].getAttribute('tabindex')).toBeNull()
    }
  })

  it('lists Models under Settings, not in the sidebar', () => {
    renderShell()
    expect(screen.queryByRole('link', { name: 'Models' })).toBeNull()
  })

  it('groups the sidebar and folds a group, saving the fold for the person', async () => {
    const { container } = renderShell()

    const sidebar = Array.from(container.querySelectorAll('nav')).find((n) =>
      n.className.includes('w-nav'),
    )!

    for (const group of ['Work', 'Lab', 'Data', 'Methods']) {
      expect(within(sidebar).getByRole('group', { name: group })).toBeTruthy()
    }

    expect(
      within(sidebar).getByRole('link', { name: 'Protocols' }),
    ).toBeTruthy()
    fireEvent.click(
      within(sidebar).getByRole('button', { name: 'Hide Methods' }),
    )
    await waitFor(() =>
      expect(
        within(sidebar).queryByRole('link', { name: 'Protocols' }),
      ).toBeNull(),
    )
    expect(
      within(sidebar)
        .getByRole('button', { name: 'Show Methods' })
        .getAttribute('aria-expanded'),
    ).toBe('false')
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('set_nav_folded', {
        p_groups: ['methods'],
      }),
    )
  })

  it('keeps Settings below the list that scrolls, outside every group', () => {
    const { container } = renderShell()

    const sidebar = Array.from(container.querySelectorAll('nav')).find((n) =>
      n.className.includes('w-nav'),
    )!

    const settings = within(sidebar).getByRole('link', { name: 'Settings' })
    expect(settings.closest('[role="group"]')).toBeNull()

    const home = within(sidebar).getByRole('link', { name: 'Home' })
    expect(home.closest('.overflow-y-auto')).not.toBeNull()
    expect(settings.closest('.overflow-y-auto')).toBeNull()
  })

  it('lists each pin under its own page, and folds them per page', async () => {
    const { container } = renderShell({
      pinned: [
        PIN,
        {
          kind: 'instrument',
          id: 'i-1',
          name: 'Plate reader 2',
          page: 'instruments',
          to: '/instruments/i-1',
        },
      ],
    })

    const sidebar = Array.from(container.querySelectorAll('nav')).find((n) =>
      n.className.includes('w-nav'),
    )!

    const underInstruments = within(sidebar).getByRole('list', {
      name: 'Pinned Instruments',
    })

    expect(
      within(underInstruments).getByRole('link', { name: 'Plate reader 2' }),
    ).toBeTruthy()
    expect(
      within(
        within(sidebar).getByRole('list', { name: 'Pinned Projects' }),
      ).getByRole('link', { name: 'Assay development' }),
    ).toBeTruthy()
    expect(within(sidebar).queryByText('Pinned projects')).toBeNull()

    fireEvent.click(
      within(sidebar).getByRole('button', { name: 'Hide pinned Instruments' }),
    )
    await waitFor(() =>
      expect(within(sidebar).queryByText('Plate reader 2')).toBeNull(),
    )

    expect(within(sidebar).getByText('Assay development')).toBeTruthy()
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('set_nav_folded', {
        p_groups: ['pins-instruments'],
      }),
    )
  })

  it('hides pins with their group when the group is folded', async () => {
    const { container } = renderShell({ pinned: [PIN] })

    const sidebar = Array.from(container.querySelectorAll('nav')).find((n) =>
      n.className.includes('w-nav'),
    )!

    fireEvent.click(within(sidebar).getByRole('button', { name: 'Hide Work' }))
    await waitFor(() =>
      expect(within(sidebar).queryByText('Assay development')).toBeNull(),
    )
  })

  it('leaves out the pages the lab hid, but never Projects or Experiments', () => {
    const { container } = renderShell({
      hiddenPages: ['shipments', 'incidents', 'projects'],
    })

    const sidebar = Array.from(container.querySelectorAll('nav')).find((n) =>
      n.className.includes('w-nav'),
    )!

    expect(
      within(sidebar).queryByRole('link', { name: 'Shipments' }),
    ).toBeNull()
    expect(
      within(sidebar).queryByRole('link', { name: 'Incidents' }),
    ).toBeNull()
    expect(within(sidebar).getByRole('link', { name: 'Projects' })).toBeTruthy()
    expect(within(sidebar).getByRole('link', { name: 'Samples' })).toBeTruthy()
  })

  it('shows the active workspace in the sidebar switcher', () => {
    renderShell()
    expect(fullSwitch().textContent).toContain('Process Development')
  })

  it('renders live counts in the sidebar', () => {
    const { container } = renderShell()

    const sidebar = Array.from(container.querySelectorAll('nav')).find((n) =>
      n.className.includes('w-nav'),
    )!

    expect(within(sidebar).getByText('3')).toBeTruthy()
    expect(within(sidebar).getByText('2')).toBeTruthy()
    expect(within(sidebar).getByText('1')).toBeTruthy()
  })

  it('collapses the sidebar to the rail with ⌘B and saves the preference', async () => {
    renderShell({
      pinned: [PIN],
    })
    expect(screen.getByText('Assay development')).toBeTruthy()
    expect(screen.getByText('Assay development')).toBeTruthy()
    fireEvent.keyDown(window, { key: 'b', metaKey: true })
    await waitFor(() =>
      expect(screen.queryByText('Assay development')).toBeNull(),
    )

    expect(screen.getAllByRole('link', { name: 'Settings' }).length).toBe(1)

    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith(
        'set_user_preference',
        expect.objectContaining({ p_nav_collapsed: true }),
      ),
    )
  })

  it('leaves no pinned heading when the caller has pinned nothing', () => {
    renderShell()
    expect(screen.queryByText('Assay development')).toBeNull()
  })

  it('opens the generated shortcuts dialog with ?', async () => {
    const user = userEvent.setup()
    renderShell()
    await user.keyboard('?')
    expect(await screen.findByText('Keyboard shortcuts')).toBeTruthy()
    expect(screen.getByText('Search and jump')).toBeTruthy()
  })
})

describe('SHELL-01 one sidebar at every width', () => {
  afterEach(() => {
    routerPath.current = '/'
  })

  it('shows the icon rail where there is no room for the full navigation', () => {
    const { container } = renderShell()
    const rail = container.querySelector('nav[class*="w-12"]')!
    const full = container.querySelector<HTMLElement>('nav[class*="w-nav"]')!

    expect(rail.className).toContain('md:flex')
    expect(rail.className).toContain('xl:hidden')
    expect(full.className).toContain('hidden')
    expect(full.className).toContain('xl:flex')
  })

  it('minimises the sidebar to the rail with one control, and expands it again', async () => {
    const user = userEvent.setup()
    const { container } = renderShell()
    expect(
      screen.getByRole('button', { name: 'Minimise navigation' }),
    ).toBeTruthy()

    await user.click(
      screen.getByRole('button', { name: 'Minimise navigation' }),
    )
    const rail = container.querySelector('nav[class*="w-12"]')!
    expect(rail.className).not.toContain('xl:hidden')
    expect(container.querySelector('nav[class*="w-nav"]')).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Expand navigation' }))
    expect(container.querySelector('nav[class*="w-nav"]')).not.toBeNull()
  })

  it('mirrors the collapse in localStorage for the next load', async () => {
    const user = userEvent.setup()
    renderShell()
    await user.click(
      screen.getByRole('button', { name: 'Minimise navigation' }),
    )
    await waitFor(() =>
      expect(localStorage.getItem('sheetbase-sidebar-collapsed')).toBe('1'),
    )
  })

  it('opens the same navigation as a drawer from the phone header, and nowhere else', async () => {
    const user = userEvent.setup()
    renderShell()
    const open = screen.getByRole('button', { name: 'Open navigation' })

    expect(open.className).toContain('md:hidden')
    expect(screen.queryByRole('button', { name: 'Menu' })).toBeNull()
    await user.click(open)
    const drawer = await screen.findByRole('dialog')
    expect(within(drawer).getByRole('link', { name: /Inbox/ })).toBeTruthy()
    expect(within(drawer).getByRole('link', { name: /Settings/ })).toBeTruthy()
  })

  it('shows the inbox count in the full navigation', () => {
    const { container } = renderShell({
      counts: { inbox: '5', datasets: '2', pipelines: '1' },
    })

    const full = container.querySelector<HTMLElement>('nav[class*="w-nav"]')!
    expect(
      within(full).getByRole('link', { name: /Inbox/ }).textContent,
    ).toContain('5')
  })

  it('renders no number for an inbox count it could not read, and the counts it has', () => {
    const { container } = renderShell({
      counts: { inbox: null, datasets: '2 errors', pipelines: '1 failed' },
    })

    const full = container.querySelector<HTMLElement>('nav[class*="w-nav"]')!
    const inbox = within(full).getByRole('link', { name: /Inbox/ })
    expect(inbox.textContent).not.toContain('0')
    expect(inbox.textContent).not.toMatch(/\d/)
    expect(inbox.textContent).toBe('Inbox')

    expect(
      within(full).getByRole('link', { name: /Datasets/ }).textContent,
    ).toContain('2 errors')
    expect(
      within(full).getByRole('link', { name: /Pipelines/ }).textContent,
    ).toContain('1 failed')
  })

  it('carries the workspace switcher in the sidebar', async () => {
    const user = userEvent.setup()
    renderShell()
    const trigger = fullSwitch()
    expect(trigger.textContent).toContain('Process Development')

    await user.click(trigger)
    await user.click(
      await screen.findByRole('menuitem', { name: 'Analytical' }),
    )
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('set_active_workspace', {
        p_workspace_id: 'ws-2',
      }),
    )
  })

  it('keeps the workspace switcher out of the top bar', () => {
    const { container } = renderShell()
    const header = container.querySelector('header')!

    expect(
      within(header).queryByRole('button', { name: 'Switch workspace' }),
    ).toBeNull()

    expect(fullSwitch().className).toContain('w-full')

    const rail = screen
      .getAllByRole('button', { name: 'Switch workspace' })
      .find((button) => button !== fullSwitch())!

    expect(rail.textContent).toBe('P')
  })

  it('has no assistant button in the top bar', () => {
    const { container } = renderShell()
    const header = container.querySelector('header')!

    expect(within(header).queryByTestId('assistant-trigger')).toBeNull()
  })

  it('offers the minimise control only where the full sidebar can render', () => {
    renderShell()

    expect(
      screen.getByRole('button', { name: 'Minimise navigation' }).className,
    ).toContain('max-xl:hidden')
  })

  it('reflows the top bar at phone width instead of clipping a control', () => {
    const { container } = renderShell()
    const header = container.querySelector('header')!

    expect(header.className).not.toContain('flex-wrap')
    expect(header.className).not.toContain('h-auto')
    const brand = within(header).getByRole('link', { name: 'Sheetbase' })

    expect(brand.className).not.toContain('max-md:hidden')
    expect(brand.querySelector('.max-md\\:sr-only')).not.toBeNull()

    expect(
      within(header).getByRole('button', { name: 'Account: Gareth P.' }),
    ).toBeTruthy()

    const search = within(header).getByRole('button', {
      name: 'Search',
    }).parentElement!

    expect(search.className).toContain('flex-1')
  })

  it('declares no sidebar styles for frames that never render', () => {
    const { container } = renderShell()
    const full = container.querySelector<HTMLElement>('nav[class*="w-nav"]')!

    expect(full.className).not.toContain('max-lg:')
    expect(full.innerHTML).not.toContain('max-lg:')
  })
})

describe('SHELL-02 notification bell and SHELL-01 workspace switch', () => {
  async function openWorkspaceMenu(user: UserEvent) {
    const trigger = fullSwitch()
    trigger.focus()
    await user.keyboard('{ArrowDown}')
  }

  it('marks every unread notification read through the API, clearing the bell', async () => {
    const user = userEvent.setup()

    const { invalidate } = renderShell({
      notifications: [
        notification({ id: 'n-1' }),
        notification({ id: 'n-2', html: 'Material lot expiring' }),
      ],
    })

    await user.click(
      screen.getByRole('button', { name: 'Notifications, 2 unread' }),
    )
    await user.click(
      await screen.findByRole('button', { name: 'Mark all seen' }),
    )

    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('mark_notifications_read', {
        p_ids: ['n-1', 'n-2'],
      }),
    )
    expect(invalidate).toHaveBeenCalled()
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Notifications' }),
      ).toBeTruthy(),
    )

    const nav = document.querySelector<HTMLElement>('nav[class*="w-nav"]')!
    expect(
      within(nav).getByRole('link', { name: /Inbox/ }).textContent,
    ).toContain('3')
  })

  it('opens a row on the record its target names and marks that row read', async () => {
    const user = userEvent.setup()
    renderShell({
      notifications: [
        notification({
          id: 'n-9',
          to: { kind: 'pipeline-run', id: 'run-9' },
          html: 'Pipeline run failed',
        }),
      ],
    })
    await user.click(
      screen.getByRole('button', { name: 'Notifications, 1 unread' }),
    )

    const row = await screen.findByRole('link', {
      name: /Pipeline run failed/,
    })

    expect(row.getAttribute('href')).toBe('/pipelines/runs/run-9')

    await user.click(row)
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('mark_notifications_read', {
        p_ids: ['n-9'],
      }),
    )

    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Mark all seen' }),
      ).toBeNull(),
    )
  })

  it('keeps the bell open with the reason when the write fails', async () => {
    const user = userEvent.setup()
    notificationsFail = true
    renderShell({ notifications: [notification({ id: 'n-1' })] })
    await user.click(
      screen.getByRole('button', { name: 'Notifications, 1 unread' }),
    )
    await user.click(
      await screen.findByRole('button', { name: 'Mark all seen' }),
    )
    expect((await screen.findByRole('alert')).textContent).toContain(
      'couldn’t be marked read',
    )
    expect(
      screen.getByRole('button', { name: 'Notifications, 1 unread' }),
    ).toBeTruthy()
  })

  it('switches workspace and re-resolves the shell when the switch succeeds', async () => {
    const user = userEvent.setup()
    const { invalidate, navigate } = renderShell()
    await openWorkspaceMenu(user)
    await user.click(
      await screen.findByRole('menuitem', { name: 'Analytical' }),
    )
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('set_active_workspace', {
        p_workspace_id: 'ws-2',
      }),
    )
    expect(invalidate).toHaveBeenCalled()

    expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ to: '/' }))
  })

  it('keeps the active workspace when a page refuses to leave', async () => {
    const unregister = registerWorkspaceLeave(async () => false)

    try {
      const user = userEvent.setup()
      const { clear } = renderShell()
      await openWorkspaceMenu(user)
      await user.click(
        await screen.findByRole('menuitem', { name: 'Analytical' }),
      )
      expect((await screen.findByRole('alert')).textContent).toContain(
        'couldn’t be opened',
      )
      expect(rpc).not.toHaveBeenCalledWith(
        'set_active_workspace',
        expect.anything(),
      )
      expect(clear).not.toHaveBeenCalled()
    } finally {
      unregister()
    }
  })

  it('reports a refused switch instead of re-resolving onto it', async () => {
    const user = userEvent.setup()
    switchReject = true
    const { invalidate, navigate } = renderShell()
    await openWorkspaceMenu(user)
    await user.click(
      await screen.findByRole('menuitem', { name: 'Analytical' }),
    )
    expect((await screen.findByRole('alert')).textContent).toContain(
      'couldn’t be opened',
    )
    expect(invalidate).not.toHaveBeenCalled()
    expect(navigate).not.toHaveBeenCalledWith({ to: '/' })
    expect(fullSwitch().textContent).toContain('Process Development')
  })

  it('applies the stored collapse preference when the user has not touched it', async () => {
    preferences = {
      appearance: 'system',
      navCollapsed: true,
      navFolded: [],
    }
    renderShell({
      pinned: [PIN],
    })
    await waitFor(() =>
      expect(screen.queryByText('Assay development')).toBeNull(),
    )
  })

  it('never lets a late preference response undo a collapse the user made', async () => {
    let release: (value: UserPreferences) => void = () => {}

    preferences = new Promise<UserPreferences>((resolve) => {
      release = resolve
    })
    renderShell({
      pinned: [PIN],
    })
    expect(screen.getByText('Assay development')).toBeTruthy()

    fireEvent.keyDown(window, { key: 'b', metaKey: true })
    await waitFor(() =>
      expect(screen.queryByText('Assay development')).toBeNull(),
    )

    release({ appearance: 'system', navCollapsed: false, navFolded: [] })
    await act(async () => {
      await Promise.resolve()
    })
    expect(screen.queryByText('Assay development')).toBeNull()
  })

  it('saves two quick collapse toggles one after the other, in the order made', async () => {
    const saved: boolean[] = []
    const releases: Array<() => void> = []
    const original = rpc.getMockImplementation()

    rpc.mockImplementation(async (name: string, args: JsonObject) => {
      if (name !== 'set_user_preference') return original?.(name, args) ?? null
      const collapsed = args.p_nav_collapsed === true

      saved.push(collapsed)
      await new Promise<void>((resolve) => releases.push(resolve))

      return null
    })

    try {
      renderShell({ pinned: [PIN] })
      fireEvent.keyDown(window, { key: 'b', metaKey: true })
      await waitFor(() => expect(saved).toEqual([true]))
      fireEvent.keyDown(window, { key: 'b', metaKey: true })
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20))
      })

      // The second save waits for the first, so it cannot land before it.
      expect(saved).toEqual([true])
      releases[0]()
      await waitFor(() => expect(saved).toEqual([true, false]))
      releases[1]()
    } finally {
      if (original) rpc.mockImplementation(original)
    }
  })
})

describe('v3 AccountMenu native signout', () => {
  async function chooseSignOut() {
    const user = userEvent.setup()
    const result = renderShell()
    screen.getByRole('button', { name: 'Account: Gareth P.' }).focus()
    await user.keyboard('{ArrowDown}')
    await user.click(await screen.findByRole('menuitem', { name: 'Sign out' }))

    return result
  }

  it('clears authenticated cache and navigates only after native success', async () => {
    const { navigate, cancelQueries, clear, invalidate } = await chooseSignOut()
    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith(
        expect.objectContaining({
          to: '/sign-in',
          search: { state: 'signed-out' },
        }),
      ),
    )
    expect(signOut).toHaveBeenCalledOnce()
    expect(cancelQueries).toHaveBeenCalledOnce()
    expect(clear).toHaveBeenCalledOnce()
    expect(invalidate).toHaveBeenCalledOnce()
    expect(signOut.mock.invocationCallOrder[0]).toBeLessThan(
      clear.mock.invocationCallOrder[0],
    )
    expect(clear.mock.invocationCallOrder[0]).toBeLessThan(
      navigate.mock.invocationCallOrder[0],
    )
  })

  it.each(['transport', 'denial', 'missing-success'])(
    'keeps the current route and cache on %s failure',
    async (failure) => {
      if (failure === 'transport')
        signOut.mockRejectedValueOnce(new Error('Network unavailable'))
      else
        signOut.mockResolvedValueOnce({
          data: null,
          error: failure === 'denial' ? { message: 'Denied' } : null,
        })

      const { navigate, cancelQueries, clear, invalidate } =
        await chooseSignOut()

      await screen.findByRole('alert')
      expect(navigate).not.toHaveBeenCalled()
      expect(cancelQueries).not.toHaveBeenCalled()
      expect(clear).not.toHaveBeenCalled()
      expect(invalidate).not.toHaveBeenCalled()
    },
  )

  it('keeps unsaved editors mounted and does not end their session', async () => {
    const guard = (event: Event) => event.preventDefault()
    window.addEventListener('beforeunload', guard)

    try {
      const { navigate, clear } = await chooseSignOut()
      expect((await screen.findByRole('alert')).textContent).toContain(
        'Your edits haven’t been discarded',
      )
      expect(signOut).not.toHaveBeenCalled()
      expect(navigate).not.toHaveBeenCalled()
      expect(clear).not.toHaveBeenCalled()
      expect(screen.getByText('Content')).toBeTruthy()
    } finally {
      window.removeEventListener('beforeunload', guard)
    }
  })

  it('signs out while offline, keeping unsynced work on the device (EXP-05.5)', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)

    try {
      const { clear } = await chooseSignOut()
      await waitFor(() => expect(signOut).toHaveBeenCalled())

      expect(clear).toHaveBeenCalled()
    } finally {
      online.mockRestore()
    }
  })

  it('still refuses to sign out while an editor holds unsaved work', async () => {
    const listener = (event: Event) => event.preventDefault()
    window.addEventListener('beforeunload', listener)

    try {
      await chooseSignOut()
      await screen.findByRole('alert')
      expect(signOut).not.toHaveBeenCalled()
    } finally {
      window.removeEventListener('beforeunload', listener)
    }
  })
})

describe('SHELL-01 landmarks in the v3 shell', () => {
  it('renders a skip link that lands on the shell main landmark', () => {
    renderShell()
    const skip = screen.getByRole('link', { name: 'Skip to content' })
    expect(skip.getAttribute('href')).toBe('#main')
    expect(screen.getByRole('main').id).toBe('main')

    expect(screen.getByRole('main').contains(screen.getByText('Content'))).toBe(
      true,
    )
  })

  it('marks the active destination aria-current=page and leaves the rest unmarked', () => {
    routerPath.current = '/projects'

    try {
      renderShell()
      const projects = screen.getAllByRole('link', { name: 'Projects' })
      expect(projects.length).toBeGreaterThan(1)

      for (const link of projects) {
        expect(link.getAttribute('aria-current')).toBe('page')
      }

      for (const link of screen.getAllByRole('link', { name: 'Schedule' })) {
        expect(link.getAttribute('aria-current')).toBeNull()
      }
    } finally {
      routerPath.current = '/'
    }
  })
})

describe('SHELL-03 global shortcuts reach the v3 shell', () => {
  it('opens the ⌘K palette from anywhere in the shell', async () => {
    const user = userEvent.setup()
    renderShell()
    expect(
      screen.queryByRole('dialog', { name: 'Search Sheetbase' }),
    ).toBeNull()
    await user.keyboard('{Meta>}k{/Meta}')

    expect(
      await screen.findByRole('dialog', { name: 'Search Sheetbase' }),
    ).toBeTruthy()
  })

  it('opens the Create menu on c and closes it again on Escape', async () => {
    const user = userEvent.setup()
    renderShell()
    await user.keyboard('c')

    const menu = await screen.findByRole('menu')
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map(
          (link) =>
            new URL(link.getAttribute('href') ?? '', 'http://localhost')
              .pathname,
        ),
    ).toEqual([
      '/experiments/new',
      '/samples',
      '/projects',
      '/sheets/new',
      '/analysis/new',
      '/import',
      '/materials',
      '/instruments',
      '/templates',
      '/protocols',
      '/pipelines',
      '/models',
    ])
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  })

  it('closes the Create menu once a destination is chosen', async () => {
    const user = userEvent.setup()
    renderShell()
    await user.keyboard('c')
    const menu = await screen.findByRole('menu')
    await user.click(within(menu).getByRole('menuitem', { name: /Template/ }))
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  })

  it('navigates on a g-sequence and ignores one typed into a field', async () => {
    const user = userEvent.setup()
    const first = renderShell()
    await user.keyboard('g')
    await user.keyboard('p')
    expect(first.navigate).toHaveBeenCalledWith({ to: '/projects' })
    first.unmount()

    first.navigate.mockClear()
    renderShell({}, <input aria-label="Route note" />)
    await user.click(screen.getByRole('textbox', { name: 'Route note' }))
    await user.keyboard('g')
    await user.keyboard('p')
    expect(first.navigate).not.toHaveBeenCalled()
  })
})

describe('QA4 · the shell badge and a count it could not read', () => {
  it('renders no number for a rejected inbox count, and the counts that did read', async () => {
    const countsClient: ShellCountClient = {
      connect: async () => ({
        query: async <Row,>(sql: string) => {
          if (sql.includes('inbox_needs_action_counts')) throw new Error('down')

          // SAFETY: the connection query result is unused; the generic row type owns the empty list.
          return { rows: [] as Row[] }
        },
        release: () => {},
      }),
      query: async <Row extends { n: string }>(sql: string) => ({
        // SAFETY: both fixtures carry the `n` column the count query selects into Row.
        rows: (sql.includes('dataset_value_flags')
          ? [{ n: '2' }]
          : [{ n: '1' }]) as Row[],
      }),
    }

    const counts = await getShellCounts('ws-1', 'u-1', countsClient)
    expect(counts.inbox).toBeNull()

    const { container } = renderShell({ counts })
    const full = container.querySelector<HTMLElement>('nav[class*="w-nav"]')!
    const inbox = within(full).getByRole('link', { name: /Inbox/ })
    expect(inbox.textContent).not.toContain('0')
    expect(inbox.textContent).not.toMatch(/\d/)

    expect(
      within(full).getByRole('link', { name: /Datasets/ }).textContent,
    ).toContain('2 errors')
    expect(
      within(full).getByRole('link', { name: /Pipelines/ }).textContent,
    ).toContain('1 failed')
  })
})
