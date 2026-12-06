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
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type {
  ProtocolAcknowledgement,
  ProtocolVersion,
} from '#/lib/controlled-protocols'
import { notebookDataClient } from '#/lib/notebook-data'
import { Route } from './$protocolId'

const ProtocolPage = Route.options.component

if (!ProtocolPage) throw new Error('Protocol route component required')

const VERSION_ID = '00000000-0000-4000-8000-000000000003'
const WORKSPACE_ID = '00000000-0000-4000-8000-000000000001'
const RECORD_ID = '00000000-0000-4000-8000-000000000002'

const recordWire = {
  id: RECORD_ID,
  workspace_id: WORKSPACE_ID,
  project_id: null,
  folder_id: null,
  kind: 'protocol_template',
  identifier: 'PRO-1',
  title: 'Harvest clarification',
  status: 'effective',
  tags: [],
  structure_version: 1,
  metadata_version: 1,
  created_at: '2026-09-01T00:00:00+00:00',
  updated_at: '2026-09-02T00:00:00+00:00',
  archived_at: null,
  deleted_at: null,
  created_by_user_id: 'sam',
  updated_by_user_id: null,
  properties: {},
  custom_fields: {},
  locked_at: null,
  locked_by_revision_id: null,
}

const version = (
  overrides: Partial<ProtocolVersion> = {},
): ProtocolVersion => ({
  id: VERSION_ID,
  workspace_id: WORKSPACE_ID,
  protocol_record_id: RECORD_ID,
  version: 3,
  status: 'effective',
  effective_at: '2026-09-02T00:00:00+00:00',
  review_due_at: null,
  change_summary: 'Hold parameters clarified.',
  created_by_user_id: 'sam',
  created_at: '2026-08-28T00:00:00+00:00',
  ...overrides,
})

let versions = [version()]
let writer = true
let acknowledgements: ProtocolAcknowledgement[] = []

const list = vi.fn(async (resource: string) => {
  if (resource === 'records') return [recordWire]

  if (resource === 'protocol_versions') return versions

  if (resource === 'protocol_acknowledgements') return acknowledgements

  return []
})

const rpc = vi.fn(async (name: string) => {
  if (name === 'is_workspace_writer') return writer

  if (name === 'acknowledge_protocol_version')
    return {
      protocol_version_id: VERSION_ID,
      user_id: 'me',
      acknowledged_at: '2026-09-03T00:00:00+00:00',
    }

  if (name === 'workspace_members_list') return []

  return []
})

vi.spyOn(notebookDataClient, 'list').mockImplementation(list)

vi.spyOn(notebookDataClient, 'rpc').mockImplementation(rpc)

function renderScreen(path = `/protocols/${RECORD_ID}?section=training`) {
  const root = createRootRoute()

  const route = createRoute({
    getParentRoute: () => root,
    path: '/protocols/$protocolId',
    validateSearch: Route.options.validateSearch,
    component: ProtocolPage,
  })

  const splat = createRoute({
    getParentRoute: () => root,
    path: '$',
    component: () => null,
  })

  const router = createRouter({
    routeTree: root.addChildren([route, splat]),
    history: createMemoryHistory({ initialEntries: [path] }),
    context: { context: { user: { id: 'me' } } },
  })

  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )

  return router
}

beforeEach(() => {
  versions = [version()]
  writer = true
  acknowledgements = []
  list.mockClear()
  rpc.mockClear()
  list.mockImplementation(async (resource: string) => {
    if (resource === 'records') return [recordWire]

    if (resource === 'protocol_versions') return versions

    if (resource === 'protocol_acknowledgements') return acknowledgements

    return []
  })
  rpc.mockImplementation(async (name: string) => {
    if (name === 'is_workspace_writer') return writer

    if (name === 'acknowledge_protocol_version')
      return {
        protocol_version_id: VERSION_ID,
        user_id: 'me',
        acknowledged_at: '2026-09-03T00:00:00+00:00',
      }

    if (name === 'workspace_members_list') return []

    return []
  })
})

afterEach(cleanup)

describe('protocol header', () => {
  it('offers a new experiment from the effective version', async () => {
    renderScreen()
    expect(await screen.findByText('New experiment from this')).toBeTruthy()
  })

  it('says the effective version once and ends the tabs on History', async () => {
    renderScreen()
    expect(await screen.findByText('Effective v3')).toBeTruthy()
    expect(screen.getAllByText('Effective v3')).toHaveLength(1)
    const links = screen.getByRole('navigation', { name: 'Protocol sections' })
    expect([...links.querySelectorAll('a')].at(-1)?.textContent).toBe('History')
  })
})

describe('protocol training tab', () => {
  it('records acknowledgement against the frozen version, not the record', async () => {
    renderScreen()
    expect(await screen.findByText('Training on v3')).toBeTruthy()
    await waitFor(() =>
      expect(list).toHaveBeenCalledWith(
        'protocol_acknowledgements',
        expect.stringContaining(VERSION_ID),
      ),
    )

    expect(
      screen.queryByRole('button', { name: /record training/i }),
    ).toBeNull()
  })

  it('offers acknowledgement to a writer and records it against the exact version', async () => {
    const user = userEvent.setup()
    renderScreen()

    const button = await screen.findByRole('button', {
      name: 'Read and acknowledge',
    })

    expect(button.hasAttribute('disabled')).toBe(false)
    await user.click(button)
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('acknowledge_protocol_version', {
        p_version_id: VERSION_ID,
      }),
    )
  })

  it('does not offer acknowledgement to a viewer the server would refuse', async () => {
    writer = false
    renderScreen()
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('is_workspace_writer', {
        p_workspace_id: WORKSPACE_ID,
      }),
    )

    const button = await screen.findByRole('button', {
      name: 'Read and acknowledge',
    })

    expect(button.hasAttribute('disabled')).toBe(true)
    expect(
      screen.getByText(
        'Only a workspace writer can acknowledge a protocol version.',
      ),
    ).toBeTruthy()
  })

  it('explains the empty state when no version is frozen yet', async () => {
    versions = []
    renderScreen()
    expect(await screen.findByText('No frozen versions yet')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'More detail' }))
    expect(
      await screen.findByText(/an experiment can only start from a version/),
    ).toBeTruthy()
  })

  it('lets the reader switch to another frozen version', async () => {
    const user = userEvent.setup()
    const olderId = '00000000-0000-4000-8000-000000000002'
    versions = [
      version(),
      version({
        id: olderId,
        version: 2,
        status: 'superseded',
        effective_at: null,
        change_summary: 'First issue.',
        created_at: '2026-07-01T00:00:00+00:00',
      }),
    ]
    renderScreen()

    const picker = await screen.findByRole('combobox', {
      name: 'Protocol version',
    })

    await user.selectOptions(picker, olderId)
    expect(await screen.findByText('Training on v2')).toBeTruthy()
    await waitFor(() =>
      expect(list).toHaveBeenCalledWith(
        'protocol_acknowledgements',
        expect.stringContaining(olderId),
      ),
    )
  })
})
