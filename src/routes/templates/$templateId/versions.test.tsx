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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { DataClientError } from '#/lib/data-client'
import * as notebookTemplateData from '#/lib/notebook-template-data'
import { notebookTemplateDataClient } from '#/lib/notebook-template-data'
import type { notebookTemplateVersionWireSchema } from '#/lib/notebook-template-data'
import * as userNames from '#/lib/user-names'

import { Route } from './versions'

interface VersionsSearch {
  state?: 'denied'
  v?: string
}

const router = vi.hoisted(() => {
  const search: VersionsSearch = {}

  return { search }
})

const client = vi.hoisted(() => ({ list: vi.fn(), rpc: vi.fn() }))
const publish = vi.hoisted(() => vi.fn())

interface PlaceholderPlacement {
  id: string
  kind: 'section_placeholder'
  order: number
  key: string
  label: string
}

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

const TPL = uuid(9)
const V1 = uuid(1)
const V2 = uuid(2)
const V3 = uuid(3)

function placeholder(
  id: string,
  order: number,
  label: string,
): PlaceholderPlacement {
  return { id, kind: 'section_placeholder', order, key: `k${order}`, label }
}

function configuration(placements: PlaceholderPlacement[]) {
  return { formatVersion: 1, parameters: [], placements }
}

type VersionWire = z.infer<typeof notebookTemplateVersionWireSchema>

function versionWire(overrides: Partial<VersionWire> = {}): VersionWire {
  return {
    id: V1,
    template_id: TPL,
    version: 1,
    lifecycle: 'published',
    configuration_format_version: 1,
    configuration: configuration([placeholder(uuid(21), 1, 'A')]),
    revision: 1,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    created_by_user_id: null,
    updated_by_user_id: null,
    published_at: '2026-01-02T00:00:00.000Z',
    published_by_user_id: 'user-9',
    reason: 'Initial',
    signed_by_user_id: null,
    signed_meaning: null,
    signed_at: null,
    retired_at: null,
    retired_by_user_id: null,
    ...overrides,
  }
}

interface RecordWire {
  id: string
  identifier: string
  title: string
  source_notebook_template_version_id: string | null
  status: string
  locked_at: string | null
  project_id: string | null
  created_by_user_id: string | null
  created_at: string
  updated_at: string
}

function recordWire(overrides: Partial<RecordWire> = {}): RecordWire {
  return {
    id: uuid(31),
    identifier: 'EXP-1',
    title: 'Run one',
    source_notebook_template_version_id: V2,
    status: 'in_progress',
    locked_at: null,
    project_id: uuid(41),
    created_by_user_id: 'user-1',
    created_at: '2026-01-03T00:00:00.000Z',
    updated_at: '2026-01-03T00:00:00.000Z',
    ...overrides,
  }
}

const VERSION_1 = versionWire({ id: V1, version: 1 })

const VERSION_2 = versionWire({
  id: V2,
  version: 2,
  configuration: configuration([
    placeholder(uuid(21), 1, 'A'),
    placeholder(uuid(22), 2, 'B'),
  ]),
})

const VERSION_3_DRAFT = versionWire({
  id: V3,
  version: 3,
  lifecycle: 'draft',
  revision: 1,
  published_at: null,
  published_by_user_id: null,
  reason: null,
})

function withData(versions: VersionWire[], records: RecordWire[] = []) {
  client.list.mockImplementation((resource: string) => {
    if (resource === 'notebook_template_versions')
      return Promise.resolve(versions)

    if (resource === 'records') return Promise.resolve(records)

    if (resource === 'projects') return Promise.resolve([])

    return Promise.resolve([])
  })
}

const routeComponent = z.custom<NonNullable<typeof Route.options.component>>(
  (value) => z.function().safeParse(value).success,
)

function renderRoute() {
  const Component = routeComponent.parse(Route.options.component)

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  const root = createRootRoute()

  const route = createRoute({
    getParentRoute: () => root,
    path: '/templates/$templateId/versions',
    validateSearch: Route.options.validateSearch,
    component: Component,
  })

  const params = new URLSearchParams()

  for (const [key, value] of Object.entries(router.search)) {
    if (value !== undefined) params.set(key, String(value))
  }

  const suffix = params.size ? `?${params.toString()}` : ''

  const instance = createRouter({
    routeTree: root.addChildren([route]),
    history: createMemoryHistory({
      initialEntries: [`/templates/${TPL}/versions${suffix}`],
    }),
    context: { context: { workspace: { id: 'ws-1', role: 'admin' } } },
  })

  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={instance} />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.spyOn(userNames, 'useUserNames').mockImplementation(() => ({
    names: {},
    loading: false,
    userLabel: (id: string) => id,
  }))
  vi.spyOn(notebookTemplateDataClient, 'list').mockImplementation(client.list)
  vi.spyOn(notebookTemplateDataClient, 'rpc').mockImplementation(client.rpc)
  vi.spyOn(
    notebookTemplateData,
    'publishNotebookTemplateVersion',
  ).mockImplementation(publish)
})

afterEach(() => {
  cleanup()
  router.search = {}
  client.list.mockReset()
  client.rpc.mockReset()
  publish.mockReset()
  vi.restoreAllMocks()
})

describe('Template versions', () => {
  it('shows the change set, signatures and record split for the populated state', async () => {
    withData([VERSION_2, VERSION_1], [recordWire()])
    renderRoute()

    expect(await screen.findByText('Changes since v1')).toBeTruthy()
    const changes = screen.getByRole('list', { name: 'Changes in version 2' })

    const added = within(changes)
      .getAllByRole('listitem')
      .find((item) => item.textContent.includes('B'))

    expect(added?.textContent).toContain('Added')

    const signatures = screen.getByText('Signatures').closest('section')

    if (!signatures) throw new Error('Signature section required')
    expect(within(signatures).getByText(/user-9/)).toBeTruthy()
    expect(within(signatures).getByText(/No signature recorded/)).toBeTruthy()

    const total = screen.getByText('Total').parentElement

    if (!total) throw new Error('Record total required')
    expect(await within(total).findByText('1')).toBeTruthy()
  })

  it('shows the empty state when the template has no versions', async () => {
    withData([])
    renderRoute()
    expect(await screen.findByText('No versions yet')).toBeTruthy()
  })

  it('shows the view-only banner in the denied state', async () => {
    router.search = { state: 'denied' }
    withData([VERSION_2, VERSION_1])
    renderRoute()
    expect(
      await screen.findByText(/Only template owners and reviewers can publish/),
    ).toBeTruthy()
  })

  it('offers retire for a published version that is not current', async () => {
    router.search = { v: V1 }
    withData([VERSION_2, VERSION_1])
    renderRoute()
    expect(
      await screen.findByRole('button', { name: 'Retire v1…' }),
    ).toBeTruthy()
  })

  it('offers no publish affordance in the denied state, even for a draft', async () => {
    router.search = { state: 'denied', v: V3 }
    withData([VERSION_3_DRAFT, VERSION_2, VERSION_1])
    renderRoute()
    await screen.findByText(/Only template owners and reviewers can publish/)
    expect(screen.queryByRole('button', { name: 'Publish v3…' })).toBeNull()
  })

  it('offers no retire affordance in the denied state for a published version', async () => {
    router.search = { state: 'denied', v: V1 }
    withData([VERSION_2, VERSION_1])
    renderRoute()
    await screen.findByText(/Only template owners and reviewers can publish/)
    expect(screen.queryByRole('button', { name: 'Retire v1…' })).toBeNull()
  })

  it('refuses a publish on a stale view and offers a reload', async () => {
    const user = userEvent.setup()
    router.search = { v: V3 }
    withData([VERSION_3_DRAFT, VERSION_2, VERSION_1])
    publish.mockRejectedValue(
      new DataClientError(
        'SB001',
        'stale Notebook Template Version revision',
        409,
      ),
    )
    renderRoute()

    await user.click(await screen.findByRole('button', { name: 'Publish v3…' }))
    await user.type(
      screen.getByPlaceholderText('e.g. Adds the stability timepoints'),
      'Adds a step',
    )
    await user.click(screen.getByRole('button', { name: 'Publish v3' }))

    expect(await screen.findByText(/publish was refused/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy()
    expect(
      screen.getByText('Reload the draft before you publish.'),
    ).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Publish v3…' })).toHaveProperty(
      'disabled',
      true,
    )
    expect(publish).toHaveBeenCalledWith(V3, 1, 'Adds a step')
  })
})
