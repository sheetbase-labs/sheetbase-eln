import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createRootRoute,
  createRoute,
  createRouter,
  createMemoryHistory,
  RouterProvider,
} from '@tanstack/react-router'
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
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
import { z } from 'zod'
import {
  PageCreateProvider,
  useHasPageCreate,
  useRunPageCreate,
} from '#/components/shell/page-create'
import type { WorkspaceMemberWire } from '#/lib/workspace-admin'
import type { EmailInvitationResult } from '#/lib/invitation-email'

const suspendMock = vi.fn()

const inviteMock =
  vi.fn<
    () => Promise<{ invitation: { id: string; email: string }; token: string }>
  >()

const emailMock = vi.fn<() => Promise<EmailInvitationResult>>()

interface MemberRouteFixture {
  role: string
  members: WorkspaceMemberWire[] | null
  gate: Promise<void> | null
  search: { invite?: string }
  workspaceId: string
  restrictedReads: string[]
  failMembers: boolean
}

const routeRef: MemberRouteFixture = {
  role: 'viewer',
  members: null,
  gate: null,
  search: {},
  workspaceId: 'ws',
  restrictedReads: [],
  failMembers: false,
}

vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(
    input instanceof Request ? input.url : String(input),
    'http://localhost',
  )

  const resource = url.pathname.split('/').at(-1)
  routeRef.restrictedReads.push(url.pathname)

  switch (resource) {
    case 'workspace_memberships':
      if (routeRef.gate) await routeRef.gate

      if (routeRef.failMembers)
        return Response.json({ message: 'down' }, { status: 500 })

      return Response.json(
        routeRef.members ??
          ['current', 'old', 'revoked'].map((userId) => ({
            id: userId,
            user_id: userId,
            role: 'scientist',
            suspended_at: null,
            created_at: '2026-09-01T00:00:00Z',
          })),
      )
    case 'workspace_groups_list':
      return Response.json([
        {
          id: '00000000-0000-4000-8000-000000000001',
          name: 'Upstream',
          member_ids: ['old'],
        },
      ])
    case 'workspace_member_status':
      return Response.json(
        ['current', 'old', 'revoked'].map((user_id) => ({
          user_id,
          last_active_at: user_id === 'old' ? null : '2026-09-25T09:40:00Z',
          training_required: user_id === 'old' ? 2 : 0,
          training_overdue: user_id === 'revoked' ? 1 : 0,
        })),
      )
    case 'workspace_signature_certifications':
      return Response.json(
        ['current', 'old', 'revoked'].map((userId) => ({
          user_id: userId,
          name: userId,
          statement_version: userId === 'old' ? 0 : 1,
          certified_at: '2026-09-01T00:00:00Z',
          identity_verified_at: '2026-09-01T00:00:00Z',
          auth_method: 'password',
          verification_requested: false,
          revoked_at: userId === 'revoked' ? '2026-09-02T00:00:00Z' : null,
        })),
      )
    case 'suspend_member': {
      const body = z
        .object({ p_workspace_id: z.string(), p_user_id: z.string() })
        .parse(await new Response(init?.body).json())

      suspendMock(body)

      return Response.json({})
    }

    case 'create_invitation': {
      const result = await inviteMock()

      return Response.json({ ...result.invitation, token: result.token })
    }

    default:
      return Response.json([])
  }
})

const { Route } = await import('./members')
const { Members } = await import('./-members-page')
const { dropSharedReads } = await import('#/lib/data-client')

afterAll(() => vi.unstubAllGlobals())

afterEach(() => {
  cleanup()
  dropSharedReads()
})

beforeEach(() => {
  routeRef.role = 'viewer'
  routeRef.members = null
  routeRef.gate = null
  routeRef.failMembers = false
  routeRef.search = {}
  routeRef.workspaceId = 'ws'
  routeRef.restrictedReads = []
  suspendMock.mockReset()
  suspendMock.mockResolvedValue(undefined)
})

// The shell's top-bar button: the one place inviting is offered, shown only
// while the members page registers it for someone allowed to manage.
function TopBarInvite() {
  const offered = useHasPageCreate('invite')
  const run = useRunPageCreate()

  return offered ? (
    <button type="button" onClick={() => run?.('invite')}>
      Invite people
    </button>
  ) : null
}

function renderMembers() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })

  client.setQueryData(['user-names', ['current', 'old', 'revoked']], {
    current: 'current',
    old: 'old',
    revoked: 'revoked',
  })
  const root = createRootRoute()

  const route = createRoute({
    getParentRoute: () => root,
    path: '/settings/workspace/members',
    component: () => (
      <PageCreateProvider>
        <TopBarInvite />
        <Members sendInvitation={emailMock} />
      </PageCreateProvider>
    ),
    validateSearch: Route.options.validateSearch,
    beforeLoad: () => ({
      context: {
        user: { id: 'viewer', name: 'Reader', email: 'reader@sheetbase.test' },
        workspace: {
          id: routeRef.workspaceId,
          name: 'Workspace',
          role: routeRef.role,
        },
      },
    }),
  })

  const router = createRouter({
    routeTree: root.addChildren([route]),
    history: createMemoryHistory({
      initialEntries: [
        `/settings/workspace/members?${new URLSearchParams(routeRef.search)}`,
      ],
    }),
  })

  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    ),
    router,
  }
}

describe('SET-02 members status', () => {
  it('refuses client accounts without restricted reads across role and workspace changes', async () => {
    routeRef.role = 'client_viewer'
    const view = renderMembers()

    expect(
      await screen.findByRole('button', { name: 'Open the client portal' }),
    ).toBeTruthy()
    expect(screen.queryByRole('table', { name: 'Members' })).toBeNull()
    expect(routeRef.restrictedReads).toEqual([])

    routeRef.role = 'owner'
    await act(() => view.router.invalidate())
    expect(await screen.findByText('current')).toBeTruthy()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Invite people' }))
    expect(await screen.findByRole('dialog')).toBeTruthy()

    routeRef.workspaceId = 'other-workspace'
    await act(() => view.router.invalidate())
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(await screen.findByText('current')).toBeTruthy()

    routeRef.restrictedReads = []
    routeRef.role = 'client_viewer'
    await act(() => view.router.invalidate())
    expect(screen.queryByRole('table', { name: 'Members' })).toBeNull()
    expect(routeRef.restrictedReads).toEqual([])

    routeRef.role = 'viewer'
    await act(() => view.router.invalidate())
    expect(await screen.findByText('current')).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows current-statement certification, explicit groups and real training separately', async () => {
    renderMembers()
    const current = (await screen.findByText('current')).closest('tr')
    const old = (await screen.findByText('old')).closest('tr')
    const revoked = (await screen.findByText('revoked')).closest('tr')

    if (!current || !old || !revoked) throw new Error('Member rows required')
    expect(await within(current).findByText('Certified')).toBeTruthy()
    expect(within(old).queryByText('Certified')).toBeNull()
    expect(
      await within(old).findByText('Identity verified / not certified'),
    ).toBeTruthy()
    expect(await within(old).findByText('Upstream')).toBeTruthy()
    expect(await within(old).findByText('2 to read')).toBeTruthy()
    expect(await within(revoked).findByText('Revoked')).toBeTruthy()
    expect(await within(revoked).findByText('1 overdue')).toBeTruthy()

    const actions = document.querySelector<HTMLElement>(
      '[data-settings-actions]',
    )

    if (!actions) throw new Error('Header actions required')
    expect(within(actions).queryByRole('button', { name: 'Groups' })).toBeNull()
    expect(
      within(actions).queryByRole('button', { name: 'Invite people' }),
    ).toBeNull()
  })

  it('keeps a body state in the members table while the members load', async () => {
    let release: () => void = () => {}

    routeRef.gate = new Promise<void>((resolve) => {
      release = resolve
    })
    renderMembers()

    const table = await screen.findByRole('table', { name: 'Members' })

    expect(within(table).getAllByRole('row').length).toBeGreaterThan(2)
    expect(screen.queryByText('No members')).toBeNull()

    release()
    expect(await screen.findByText('current')).toBeTruthy()
  })

  // A thousand rows re-render on every key, so a loaded CI machine takes more
  // than the default five seconds typing it out. Paste the query in one go and
  // give the render room.
  it('lists a thousand members and search narrows them', async () => {
    const user = userEvent.setup({ delay: null })
    const ids = Array.from({ length: 1000 }, (_, i) => `u${i}`)

    routeRef.members = ids.map((userId) => ({
      id: userId,
      workspace_id: 'ws',
      user_id: userId,
      role: 'scientist',
      suspended_at: null,
      created_at: '2026-09-01T00:00:00Z',
      updated_at: '2026-09-01T00:00:00Z',
    }))

    const view = renderMembers()

    view.client.setQueryData(
      ['user-names', ids],
      Object.fromEntries(ids.map((id) => [id, id])),
    )

    const box = await screen.findByRole('searchbox', {
      name: 'Search members',
    })

    await waitFor(() =>
      expect(box.getAttribute('placeholder')).toBe('Search 1,000 members'),
    )
    await screen.findByText('u0')

    await user.click(box)
    await user.paste('u99')
    await waitFor(() => {
      expect(screen.queryByText('u0')).toBeNull()
    })
    expect(screen.getByText('u990')).toBeTruthy()
  }, 30_000)

  it('states the empty members copy once the load returns no members', async () => {
    routeRef.members = []
    renderMembers()

    expect(await screen.findByText('No members')).toBeTruthy()
    expect(
      screen.getByText('Invite people to work in this workspace.'),
    ).toBeTruthy()
  })

  it('says the list could not load rather than showing an empty workspace', async () => {
    routeRef.failMembers = true
    renderMembers()

    expect(
      await screen.findByText('Couldn’t load the member list.', undefined, {
        timeout: 20_000,
      }),
    ).toBeTruthy()
    expect(screen.queryByText('No members')).toBeNull()
    expect(screen.queryByPlaceholderText(/Search \d+ members/)).toBeNull()
  }, 30_000)

  it('confirms before suspending, so a dropdown choice cannot end access alone', async () => {
    const user = userEvent.setup()

    routeRef.role = 'owner'
    renderMembers()

    await user.click(await screen.findByText('old'))

    const detail = await screen.findByRole('dialog')
    await user.click(within(detail).getByRole('button', { name: 'Suspend' }))
    expect(suspendMock).not.toHaveBeenCalled()

    const dialog = await screen.findByRole('alertdialog')
    await user.click(within(dialog).getByRole('button', { name: 'Suspend' }))
    await waitFor(() =>
      expect(suspendMock).toHaveBeenCalledWith({
        p_workspace_id: 'ws',
        p_user_id: 'old',
      }),
    )
  })

  it('leaves the invite address unflagged until the dialog is used', async () => {
    const user = userEvent.setup()
    routeRef.role = 'owner'
    renderMembers()

    await user.click(
      await screen.findByRole('button', { name: 'Invite people' }),
    )
    const email = await screen.findByRole('textbox', { name: /Email address/ })

    expect(email.getAttribute('aria-invalid')).toBeNull()
    expect(email.hasAttribute('aria-describedby')).toBe(false)
    expect(screen.queryByText('Enter an email address.')).toBeNull()

    const send = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Create invitation link',
    })

    expect(send.disabled).toBe(true)

    await user.type(email, 'not-an-email')
    expect(screen.getByText('Enter an email address.')).toBeTruthy()
    expect(email.getAttribute('aria-invalid')).toBe('true')

    await user.clear(email)
    await user.type(email, 'qa@cdmo.example')
    expect(screen.queryByText('Enter an email address.')).toBeNull()
    expect(send.disabled).toBe(false)
  })

  it('explains a rejected invite address and links the reason to the field', async () => {
    const user = userEvent.setup()
    routeRef.role = 'owner'
    renderMembers()

    await user.click(
      await screen.findByRole('button', { name: 'Invite people' }),
    )
    const email = await screen.findByRole('textbox', { name: /Email address/ })
    await user.type(email, 'not-an-email')

    const describedBy = email.getAttribute('aria-describedby')
    expect(describedBy).toBeTruthy()
    const message = describedBy ? document.getElementById(describedBy) : null
    expect(message?.textContent).toBe('Enter an email address.')
    expect(email.getAttribute('aria-invalid')).toBe('true')

    const send = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Create invitation link',
    })

    expect(send.disabled).toBe(true)
  })

  it('shows the one-time invitation link after inviting when the install has no mail server', async () => {
    const user = userEvent.setup()
    routeRef.role = 'owner'
    emailMock.mockResolvedValue({ sent: false, reason: 'no_mail_server' })
    inviteMock.mockResolvedValue({
      invitation: { id: 'inv-1', email: 'qa@cdmo.example' },
      token: 'tok 123',
    })
    renderMembers()

    await user.click(
      await screen.findByRole('button', { name: 'Invite people' }),
    )
    await user.type(
      await screen.findByRole('textbox', { name: /Email address/ }),
      'qa@cdmo.example',
    )
    await user.click(
      screen.getByRole('button', { name: 'Create invitation link' }),
    )

    const link = await screen.findByRole<HTMLInputElement>('textbox', {
      name: 'Invitation link',
    })

    expect(link.value).toBe(
      `${window.location.origin}/accept-invitation?token=tok%20123`,
    )
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeTruthy()
    expect(screen.getByText('Send this link to the invitee')).toBeTruthy()
  })

  it('emails the invitation when the install can send mail, keeping the link as a fallback', async () => {
    const user = userEvent.setup()
    routeRef.role = 'owner'
    emailMock.mockResolvedValue({ sent: true })
    inviteMock.mockResolvedValue({
      invitation: { id: 'inv-2', email: 'qa@cdmo.example' },
      token: 'tok 456',
    })
    renderMembers()

    await user.click(
      await screen.findByRole('button', { name: 'Invite people' }),
    )
    await user.type(
      await screen.findByRole('textbox', { name: /Email address/ }),
      'qa@cdmo.example',
    )
    await user.click(
      screen.getByRole('button', { name: 'Create invitation link' }),
    )

    expect(
      await screen.findByText('Invitation sent to qa@cdmo.example'),
    ).toBeTruthy()
    expect(emailMock).toHaveBeenCalledWith({
      data: { workspaceId: 'ws', invitationId: 'inv-2', token: 'tok 456' },
    })

    const link = await screen.findByRole<HTMLInputElement>('textbox', {
      name: 'Invitation link',
    })

    expect(link.value).toContain('token=tok%20456')
  })

  it('says so and keeps the link when the email does not go out', async () => {
    const user = userEvent.setup()
    routeRef.role = 'owner'
    emailMock.mockResolvedValue({ sent: false, reason: 'send_failed' })
    inviteMock.mockResolvedValue({
      invitation: { id: 'inv-3', email: 'qa@cdmo.example' },
      token: 'tok 789',
    })
    renderMembers()

    await user.click(
      await screen.findByRole('button', { name: 'Invite people' }),
    )
    await user.type(
      await screen.findByRole('textbox', { name: /Email address/ }),
      'qa@cdmo.example',
    )
    await user.click(
      screen.getByRole('button', { name: 'Create invitation link' }),
    )

    expect(await screen.findByText(/didn’t go out/)).toBeTruthy()
  })

  it('opens the invite dialog on Administrator for the signature-certification deep link', async () => {
    routeRef.role = 'owner'
    routeRef.search = { invite: 'admin' }
    renderMembers()

    const role = await screen.findByRole<HTMLSelectElement>('combobox', {
      name: 'Role',
    })

    expect(role.value).toBe('admin')
  })
})
