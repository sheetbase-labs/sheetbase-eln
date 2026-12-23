import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import {
  act,
  cleanup,
  render as renderRaw,
  screen,
  waitFor,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { UserEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { Toaster } from '#/components/ui/sonner'
import type { DataClient } from '#/lib/data-client'
import type { RecordWire } from '#/lib/notebook-data'
import type { JsonObject } from '#/lib/workspace-admin'

import { FORM_READ_TIMEOUT_MS, NewExperiment } from './new'

const PROTOCOL_VERSION_ID = '0e010000-0000-4000-8000-000000000301'
const PROTOCOL_RECORD_ID = '0e010000-0000-4000-8000-000000000302'

const PROTOCOL_VERSION = {
  id: PROTOCOL_VERSION_ID,
  protocol_record_id: PROTOCOL_RECORD_ID,
  version: 2,
}

const PROTOCOL = {
  id: PROTOCOL_RECORD_ID,
  identifier: 'PRT-1',
  title: 'Protocol A',
}

const WRITABLE_PROJECT_ID = '00000000-0000-4000-8000-000000000001'
const READ_ONLY_PROJECT_ID = '00000000-0000-4000-8000-000000000002'

function assignment(project_id: string, can_edit: boolean) {
  return {
    project_id,
    access_level: can_edit ? 'owner' : 'viewer',
    can_view: true,
    can_edit,
    can_review: false,
    can_manage: can_edit,
    client_portal: false,
  }
}

function project(id: string, title: string, archived = false) {
  return {
    id,
    title,
    archived_at: archived ? '2026-09-25T08:40:00.000Z' : null,
    status: archived ? 'complete' : 'in_progress',
  }
}

function recordWire(id: string, identifier: string, title: string): RecordWire {
  return {
    id,
    workspace_id: '00000000-0000-4000-8000-0000000000aa',
    project_id: WRITABLE_PROJECT_ID,
    folder_id: null,
    kind: 'experiment',
    identifier,
    title,
    status: 'draft',
    tags: [],
    structure_version: 1,
    metadata_version: 1,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    archived_at: null,
    deleted_at: null,
    created_by_user_id: 'u1',
    updated_by_user_id: null,
    properties: {},
    custom_fields: {},
    locked_at: null,
    locked_by_revision_id: null,
  }
}

interface RpcCall {
  name: string
  args: JsonObject
}

interface State {
  projects: ReturnType<typeof project>[]
  permissions: ReturnType<typeof assignment>[]
  sample: { id: string; identifier: string; title: string } | null
  sampleGate: Promise<void> | null
  sampleFails: boolean
  projectsHang: boolean
  permissionsHang: boolean
  createFailure: string | null
  rpcs: RpcCall[]
}

const state: State = {
  projects: [project(WRITABLE_PROJECT_ID, 'Project A')],
  permissions: [assignment(WRITABLE_PROJECT_ID, true)],
  sample: null,
  sampleGate: null,
  sampleFails: false,
  projectsHang: false,
  permissionsHang: false,
  createFailure: null,
  rpcs: [],
}

function blockWire() {
  return {
    id: 'blk-1',
    record_id: 'rec-1',
    type: 'protocol_reference',
    payload: {},
    payload_schema_version: 1,
    order: 1,
    version: 1,
  }
}

function asRows<T>(rows: unknown[]): T[] {
  // SAFETY: the fixtures are the wire rows the production parsers accept.
  return rows as T[]
}

function asValue<T>(read: () => object | null): T {
  // SAFETY: each fake branch returns the shape its caller parses.
  return read() as T
}

function fakeClient(): DataClient {
  const list = async <T,>(resource: string, query = ''): Promise<T[]> => {
    if (resource === 'projects') {
      if (state.projectsHang) return new Promise(() => {})

      return asRows<T>(state.projects)
    }

    if (resource === 'protocol_versions') return asRows<T>([PROTOCOL_VERSION])

    if (resource === 'records') {
      if (query.includes('protocol_template')) return asRows<T>([PROTOCOL])

      if (query.includes('metadata_version'))
        return asRows<T>([{ metadata_version: 1 }])

      if (query.includes('id=eq.smp-1') && state.sampleFails)
        throw new Error('read refused')

      if (query.includes('id=eq.smp-1') && state.sample) {
        const found = state.sample

        return state.sampleGate
          ? state.sampleGate.then(() => asRows<T>([found]))
          : asRows<T>([found])
      }

      if (query.includes(`id=eq.${PROTOCOL.id}`))
        return asRows<T>([{ identifier: PROTOCOL.identifier }])

      return []
    }

    return []
  }

  const rpc = async <T,>(name: string, args: JsonObject): Promise<T> => {
    state.rpcs.push({ name, args })

    if (name === 'workspace_members_list') return asValue<T>(() => [])

    if (name === 'my_project_permissions') {
      if (state.permissionsHang) return new Promise(() => {})

      return asValue<T>(() => state.permissions)
    }

    if (name === 'acknowledge_protocol_version')
      return asValue<T>(() => ({
        protocol_version_id: PROTOCOL_VERSION_ID,
        user_id: 'u1',
        acknowledged_at: '2026-01-01T00:00:00.000Z',
      }))

    if (name === 'create_record_with_blocks') {
      if (state.createFailure) throw new Error(state.createFailure)

      return asValue<T>(() => ({
        record: recordWire('rec-1', 'EXP-0001', 'AAV9 stability'),
        blocks: [],
      }))
    }

    if (name === 'create_record_link') return asValue<T>(() => ({}))

    if (name === 'insert_block')
      return asValue<T>(() => ({ block: blockWire(), structure_version: 2 }))

    if (name === 'pin_protocol_reference')
      return asValue<T>(() => ({
        block: blockWire(),
        revision: { id: 'rev-1' },
        copied_steps: [],
        structure_version: 2,
      }))

    return asValue<T>(() => null)
  }

  return {
    list,
    rpc,
    count: async () => 0,
    insert: async <T,>() => asValue<T>(() => null),
    patch: async <T,>() => asRows<T>([]),
    remove: async () => [],
  }
}

function rpcNames(): string[] {
  return state.rpcs.map((call) => call.name)
}

interface ExperimentSearch {
  [param: string]: string
}

interface SearchRef {
  current: ExperimentSearch
}

const search: SearchRef = { current: {} }

function rpcArgs(name: string): JsonObject | undefined {
  return state.rpcs.find((call) => call.name === name)?.args
}

function renderForm(
  client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  }),
) {
  const text = new URLSearchParams()

  if (search.current.sample) text.set('sample', search.current.sample)

  const root = createRootRoute({
    component: () => (
      <>
        <Outlet />
        <Toaster />
      </>
    ),
  })

  const route = createRoute({
    getParentRoute: () => root,
    path: '/experiments/new',
    validateSearch: (value): ExperimentSearch =>
      z.record(z.string(), z.string()).catch({}).parse(value),
    beforeLoad: () => ({
      auth: {
        user: { id: 'u1', name: 'Gareth' },
        workspace: { id: 'ws', role: 'owner' },
      },
    }),
    component: () => <NewExperiment client={fakeClient()} />,
  })

  const router = createRouter({
    routeTree: root.addChildren([route]),
    history: createMemoryHistory({
      initialEntries: [`/experiments/new?${text.toString()}`],
    }),
  })

  return {
    router,
    ...renderRaw(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    ),
  }
}

async function submitForm(
  user: UserEvent,
  {
    start = false,
    acknowledge,
  }: { start?: boolean; acknowledge?: boolean } = {},
) {
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: /^Project/ }).textContent,
    ).toContain('Project A'),
  )

  await waitFor(() =>
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: /^Project/ })
        .disabled,
    ).toBe(false),
  )
  await user.type(
    screen.getByRole('textbox', { name: /^Title/ }),
    'AAV9 stability',
  )

  await user.click(await screen.findByRole('radio', { name: /Protocol A/ }))

  if (start) {
    await user.click(
      screen.getByRole('checkbox', { name: /Start the experiment now/ }),
    )

    if (acknowledge ?? true) {
      await user.click(
        screen.getByRole('checkbox', { name: /I have read this protocol/ }),
      )
    }
  }

  await user.click(
    screen.getByRole('button', {
      name: start ? 'Create and start' : 'Create draft',
    }),
  )
}

beforeEach(() => {
  state.projects = [project(WRITABLE_PROJECT_ID, 'Project A')]
  state.permissions = [assignment(WRITABLE_PROJECT_ID, true)]
  state.sample = null
  state.sampleGate = null
  state.sampleFails = false
  state.projectsHang = false
  state.permissionsHang = false
  state.createFailure = null
  state.rpcs = []
  search.current = {}
})

afterEach(() => {
  search.current = {}
  cleanup()
})

describe('new experiment', () => {
  it('opens the title box for typing, with the cursor in it, once the page is live', async () => {
    renderForm()

    const title = await screen.findByRole<HTMLInputElement>('textbox', {
      name: /^Title/,
    })

    await waitFor(() => expect(title.disabled).toBe(false))
    expect(document.activeElement).toBe(title)
  })

  it('links the sample handed over by the page that opened the form', async () => {
    search.current = { sample: 'smp-1' }
    state.sample = { id: 'smp-1', identifier: 'SMP-0001', title: 'Lysate' }
    const user = userEvent.setup()
    renderForm()
    expect(await screen.findByText(/SMP-0001/)).toBeTruthy()
    await submitForm(user)

    await waitFor(() =>
      expect(
        state.rpcs.filter(
          (call) =>
            call.name === 'create_record_link' &&
            call.args.p_target_record_id === 'smp-1',
        ),
      ).not.toHaveLength(0),
    )
  })

  it('does not create before the sample handed over has been read', async () => {
    search.current = { sample: 'smp-1' }
    state.sample = { id: 'smp-1', identifier: 'SMP-0001', title: 'Lysate' }
    let release: () => void = () => {}

    state.sampleGate = new Promise<void>((resolve) => {
      release = resolve
    })

    renderForm()

    const create = await screen.findByRole('button', { name: 'Create draft' })

    // Everything else is ready: only the sample is still being read.
    await waitFor(() => expect(create).toHaveProperty('disabled', true))
    await screen.findByRole('radio', { name: /Protocol A/ })
    await new Promise((resolve) => setTimeout(resolve, 50))

    expect(create).toHaveProperty('disabled', true)
    release()
    expect(await screen.findByText(/SMP-0001/)).toBeTruthy()
    await waitFor(() => expect(create).toHaveProperty('disabled', false))
  })

  it('says so and lets the person carry on when the sample cannot be read', async () => {
    search.current = { sample: 'smp-1' }
    state.sampleFails = true
    renderForm()
    expect(
      await screen.findByText(
        /could not be read, so this experiment/,
        undefined,
        {
          timeout: 15_000,
        },
      ),
    ).toBeTruthy()

    const create = screen.getByRole('button', { name: 'Create draft' })

    await waitFor(() => expect(create).toHaveProperty('disabled', false))
  }, 20_000)

  it('leaves a draft when a protocol version is chosen but Start now is unticked', async () => {
    const user = userEvent.setup()
    renderForm()
    await submitForm(user)

    await waitFor(() =>
      expect(rpcNames()).toContain('create_record_with_blocks'),
    )
    expect(rpcArgs('create_record_link')).toMatchObject({
      p_source_record_id: 'rec-1',
      p_target_record_id: PROTOCOL_RECORD_ID,
    })
    expect(rpcNames()).not.toContain('start_experiment')
  })

  it('starts with the pinned version when Start now is ticked', async () => {
    const user = userEvent.setup()
    renderForm()
    await submitForm(user, { start: true })

    await waitFor(() =>
      expect(rpcArgs('start_experiment')).toMatchObject({
        p_protocol_version_id: PROTOCOL_VERSION_ID,
      }),
    )
  })

  it('acknowledges the protocol version before creating anything when starting', async () => {
    const user = userEvent.setup()
    renderForm()
    await submitForm(user, { start: true })

    await waitFor(() =>
      expect(rpcNames()).toContain('create_record_with_blocks'),
    )
    const names = rpcNames()

    expect(names.indexOf('acknowledge_protocol_version')).toBeLessThan(
      names.indexOf('create_record_with_blocks'),
    )
    expect(rpcArgs('acknowledge_protocol_version')).toMatchObject({
      p_version_id: PROTOCOL_VERSION.id,
    })
  })

  it('does not create a draft when the protocol version is not acknowledged', async () => {
    const user = userEvent.setup()
    renderForm()
    await submitForm(user, { start: true, acknowledge: false })

    expect(
      await screen.findByText(/Acknowledge the protocol version/),
    ).toBeTruthy()
    expect(rpcNames()).not.toContain('create_record_with_blocks')
  })

  it('offers a project made moments ago, not the project list read at the last visit', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    client.setQueryData(['ui-port', 'experiments', 'new', 'projects'], [])

    client.setQueryData(['ui-port', 'experiments', 'new', 'project-access'], [])
    renderForm(client)

    const field = await screen.findByRole('button', { name: /^Project/ })
    await waitFor(() => expect(field.textContent).toContain('Project A'))
  })

  it('defaults to a project the account can edit and marks view-only projects', async () => {
    state.projects = [
      project(READ_ONLY_PROJECT_ID, 'A view-only project'),
      project(WRITABLE_PROJECT_ID, 'B edit project'),
    ]
    state.permissions = [
      assignment(READ_ONLY_PROJECT_ID, false),
      assignment(WRITABLE_PROJECT_ID, true),
    ]
    renderForm()

    const field = await screen.findByRole('button', { name: /^Project/ })
    await waitFor(() => expect(field.textContent).toContain('B edit project'))

    await userEvent.setup().click(field)

    const viewOnly = await screen.findByRole('option', {
      name: /A view-only project/,
    })

    expect(viewOnly.getAttribute('aria-disabled')).toBe('true')
    expect(viewOnly.textContent).toContain('Read-only')
  })

  it('never defaults to an archived project and says why it is unusable', async () => {
    state.projects = [
      project(READ_ONLY_PROJECT_ID, 'A archived project', true),
      project(WRITABLE_PROJECT_ID, 'B edit project'),
    ]
    state.permissions = [
      assignment(READ_ONLY_PROJECT_ID, true),
      assignment(WRITABLE_PROJECT_ID, true),
    ]
    renderForm()

    const field = await screen.findByRole('button', { name: /^Project/ })
    await waitFor(() => expect(field.textContent).toContain('B edit project'))

    await userEvent.setup().click(field)

    const archived = await screen.findByRole('option', {
      name: /A archived project/,
    })

    expect(archived.getAttribute('aria-disabled')).toBe('true')
    expect(archived.textContent).toContain('Archived')
  })

  it('states the access failure instead of hanging when the permission read never settles', async () => {
    vi.useFakeTimers()

    try {
      state.permissionsHang = true
      renderForm()
      await act(async () => {
        await vi.advanceTimersByTimeAsync(FORM_READ_TIMEOUT_MS + 1000)
      })

      expect(
        screen.queryByText(/Checking which projects you can write to/),
      ).toBeNull()
      expect(
        screen.getByText(/Couldn’t check your project access/),
      ).toBeDefined()
      expect(screen.getByRole('button', { name: 'Try again' })).toBeDefined()
      expect(
        screen.getByRole<HTMLButtonElement>('button', { name: /^Project/ })
          .disabled,
      ).toBe(false)
      expect(
        screen.getByRole('button', {
          name: 'Create draft',
        }),
      ).toHaveProperty('disabled', false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('states the project-list failure instead of hanging when that read never settles', async () => {
    vi.useFakeTimers()

    try {
      state.projectsHang = true
      renderForm()
      await act(async () => {
        await vi.advanceTimersByTimeAsync(FORM_READ_TIMEOUT_MS + 1000)
      })

      expect(screen.queryByText(/Loading the projects/)).toBeNull()
      expect(screen.getByText(/Couldn’t load the project list/)).toBeDefined()
      expect(screen.getByRole('button', { name: 'Try again' })).toBeDefined()

      expect(
        screen.getByRole('button', {
          name: 'Create draft',
        }),
      ).toHaveProperty('disabled', true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('reports the server refusal inline and in a toast when the create is denied', async () => {
    state.createFailure =
      'new row violates row-level security policy "records_live_insert" for table "records"'
    const user = userEvent.setup()
    const { router } = renderForm()
    await submitForm(user)

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('permission')
    expect(alert.textContent).toContain('edit access')
    await waitFor(() =>
      expect(screen.getAllByText(/permission/).length).toBeGreaterThan(1),
    )
    expect(router.state.location.pathname).toBe('/experiments/new')
  })
})
