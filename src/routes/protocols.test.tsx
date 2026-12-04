import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import type * as router from '@tanstack/react-router'
import type { NotebookRecord } from '#/lib/notebook-data'
import { Route } from './protocols'

interface ProtocolFixtures {
  protocols: NotebookRecord[]
}

const fixtures = vi.hoisted<ProtocolFixtures>(() => ({ protocols: [] }))

type FileRouteOptions = Parameters<ReturnType<typeof router.createFileRoute>>[0]

const search = vi.hoisted<{ value: { q?: string } }>(() => ({
  value: {},
}))

// oxlint-disable-next-line anti-slop/no-module-mocking -- The file-route factory is bound to the generated route tree at build time and this suite renders the route component directly, supplying the router context the shell would.
vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (config: FileRouteOptions) => ({
    fullPath: '/protocols',
    useRouteContext: () => ({ context: { user: { id: 'u1' } } }),
    useSearch: () => search.value,
    options: config,
  }),
  useSearch: () => ({}),
  useNavigate: () => vi.fn(),
  useRouterState: () => true,
  Outlet: () => null,
  redirect: (options: { to: string }) => options,
  Link: ({
    to,
    children,
    ...props
  }: React.ComponentProps<'a'> & { to?: string }) => (
    <a href={to ?? '#'} {...props}>
      {children}
    </a>
  ),
}))

function wireOf(record: NotebookRecord) {
  return {
    id: record.id,
    workspace_id: 'ws-1',
    project_id: record.projectId,
    folder_id: record.folderId,
    kind: record.kind,
    identifier: record.identifier,
    title: record.title,
    status: record.status,
    tags: record.tags,
    structure_version: record.structureVersion,
    metadata_version: record.metadataVersion,
    created_at: record.createdAt,
    updated_at: record.updatedAt,
    archived_at: record.archivedAt,
    deleted_at: record.deletedAt,
    created_by_user_id: record.createdByUserId,
    updated_by_user_id: record.updatedByUserId,
    locked_at: record.lockedAt,
    locked_by_revision_id: record.lockedByRevisionId,
  }
}

vi.hoisted(() => {
  const transport: typeof fetch = async (input, _init) => {
    const url = new URL(
      z
        .union([z.string(), z.instanceof(URL), z.instanceof(Request)])
        .transform((value) => {
          if (value instanceof URL) return value.toString()

          if (value instanceof Request) return value.url

          return value
        })
        .parse(input),
      'http://localhost',
    )

    const rows = url.pathname.endsWith('/records')
      ? fixtures.protocols.map(wireOf)
      : []

    return new Response(JSON.stringify(rows), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  vi.stubGlobal('fetch', transport)
})

function makeProtocol(overrides: Partial<NotebookRecord> = {}): NotebookRecord {
  return {
    id: 'prt-1',
    projectId: null,
    kind: 'protocol_template',
    identifier: 'PRT-0001',
    title: 'Alpha protocol',
    status: 'active',
    tags: [],
    structureVersion: 1,
    metadataVersion: 1,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    archivedAt: null,
    deletedAt: null,
    createdByUserId: 'u1',
    updatedByUserId: null,
    properties: {},
    lockedAt: null,
    lockedByRevisionId: null,
    ...overrides,
  }
}

function renderRoute() {
  const Component = Route.options.component

  if (!Component) throw new Error('Protocols list component required')

  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <Component />
    </QueryClientProvider>,
  )
}

afterEach(cleanup)

beforeEach(() => {
  vi.resetAllMocks()
  search.value = {}
})

describe('protocols toolbar', () => {
  it('reorders the list when a column header is clicked', async () => {
    const user = userEvent.setup()
    fixtures.protocols = [
      makeProtocol({
        id: 'prt-1',
        identifier: 'PRT-0001',
        title: 'Alpha protocol',
        updatedAt: '2026-01-01T00:00:00Z',
      }),
      makeProtocol({
        id: 'prt-2',
        identifier: 'PRT-0002',
        title: 'Zeta protocol',
        updatedAt: '2026-06-01T00:00:00Z',
      }),
    ]
    renderRoute()

    expect(await screen.findAllByText('PRT-0002')).not.toHaveLength(0)
    const table = screen.getByRole('table', { name: 'Protocols' })

    const ids = () =>
      within(table)
        .getAllByText(/^PRT-\d+$/)
        .map((cell) => cell.textContent)

    expect(ids()).toEqual(['PRT-0002', 'PRT-0001'])

    await user.click(within(table).getByRole('button', { name: /^Protocol/ }))

    expect(ids()).toEqual(['PRT-0001', 'PRT-0002'])
    expect(screen.getByRole('button', { name: 'Sort: Protocol' })).toBeTruthy()
  })

  it('renders the empty state, not the grid, when nothing matches', async () => {
    fixtures.protocols = []
    search.value = { q: 'zzzz' }
    renderRoute()

    expect(await screen.findByText(/No protocols match/)).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
  })
})
