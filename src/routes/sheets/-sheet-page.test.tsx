import {
  cleanup,
  fireEvent,
  render as renderRaw,
  screen,
  waitFor,
} from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Toaster } from '#/components/ui/sonner'
import type { CanonicalSheetWorkspace } from '#/components/sheet/canonical-sheet-workspace'
import type { DataClient } from '#/lib/data-client'
import type { SheetInstance } from '#/lib/sheet-instance-data'
import { validSheetInstanceState } from '#/lib/sheet-instance.test'

import { ComposedSheetRoute } from './-sheet-page'

interface SheetPageSearch {
  projectId?: string
}

type WorkspaceProps = React.ComponentProps<typeof CanonicalSheetWorkspace>

let mockSearchState: SheetPageSearch = {}
let workspaceProps: WorkspaceProps | null = null
let instance: SheetInstance | null = null
let workspaceRole = 'owner'
let canEditProject = true
let reviewState: string | null = null

function WorkspaceStub(props: WorkspaceProps) {
  workspaceProps = props

  return <div data-testid="sheet-workspace" />
}

function sheetWire(row: SheetInstance) {
  return {
    id: row.id,
    workspace_id: row.workspaceId,
    project_id: row.projectId,
    notebook_record_id: row.notebookRecordId,
    source_definition_version_id: row.sourceDefinitionVersionId,
    display_id: row.displayId ?? null,
    name: row.name,
    description: row.description,
    lifecycle: row.lifecycle,
    revision: row.revision,
    state: row.state,
    duplicated_from_instance_id: row.duplicatedFromInstanceId,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    created_by_user_id: row.createdByUserId,
    updated_by_user_id: row.updatedByUserId,
  }
}

const SHEET_ID = '0e010000-0000-4000-8000-000000000201'
const PROJECT_ID = '0e010000-0000-4000-8000-000000000202'
const URL_PROJECT_ID = '0e010000-0000-4000-8000-000000000203'
const WORKSPACE_ID = '0e010000-0000-4000-8000-000000000204'

const RECORD_ID = '0e010000-0000-4000-8000-000000000205'
const REVISION_ID = '0e010000-0000-4000-8000-000000000206'

const recordWire = {
  id: RECORD_ID,
  workspace_id: WORKSPACE_ID,
  project_id: PROJECT_ID,
  folder_id: null,
  kind: 'experiment',
  identifier: 'EXP-09',
  title: 'Viability after thaw',
  status: 'in_progress',
  tags: [],
  structure_version: 1,
  metadata_version: 1,
  created_at: '2026-09-01T00:00:00.000Z',
  updated_at: '2026-09-02T00:00:00.000Z',
  archived_at: null,
  deleted_at: null,
  created_by_user_id: 'gareth',
  updated_by_user_id: null,
  properties: {},
  locked_at: null,
  locked_by_revision_id: null,
}

function notebookRows(resource: string): unknown[] {
  if (resource === 'projects') return [projectWire]

  if (resource === 'records') return [recordWire]

  if (resource === 'review_submissions' && reviewState)
    return [
      {
        id: 'sub',
        record_id: RECORD_ID,
        revision_id: REVISION_ID,
        state: reviewState,
      },
    ]

  return []
}

function myPermissions() {
  return [
    {
      project_id: PROJECT_ID,
      access_level: canEditProject ? 'editor' : 'viewer',
      can_view: true,
      can_edit: canEditProject,
      can_review: false,
      can_manage: false,
      client_portal: false,
    },
    {
      project_id: URL_PROJECT_ID,
      access_level: 'editor',
      can_view: true,
      can_edit: true,
      can_review: false,
      can_manage: false,
      client_portal: false,
    },
  ]
}

const projectWire = {
  id: PROJECT_ID,
  key: 'PRJ-09',
  title: 'AAV9 transfer',
  status: 'active',
  created_at: '2026-09-01T00:00:00.000Z',
  updated_at: '2026-09-02T00:00:00.000Z',
  archived_at: null,
}

function asRows<T>(rows: unknown[]): T[] {
  // SAFETY: the fixtures are the wire rows the production parsers accept.
  return rows as T[]
}

function asValue<T>(read: () => object | null): T {
  // SAFETY: each fake branch returns the shape its caller parses.
  return read() as T
}

function fakeClients() {
  const sheets: DataClient = {
    list: async <T,>(resource: string) =>
      asRows<T>(
        resource === 'sheet_instances' && instance ? [sheetWire(instance)] : [],
      ),
    rpc: async <T,>() => asValue<T>(() => null),
    count: async () => 0,
    insert: async <T,>() => asValue<T>(() => null),
    patch: async <T,>() => asRows<T>([]),
    remove: async () => [],
  }

  const notebook: DataClient = {
    list: async <T,>(resource: string) => asRows<T>(notebookRows(resource)),
    rpc: async <T,>(name: string) =>
      asValue<T>(() =>
        name === 'my_project_permissions' ? myPermissions() : null,
      ),
    count: async () => 0,
    insert: async <T,>() => asValue<T>(() => null),
    patch: async <T,>() => asRows<T>([]),
    remove: async () => [],
  }

  return { sheets, notebook }
}

function renderRoute() {
  const params = new URLSearchParams()

  for (const [key, value] of Object.entries(mockSearchState)) {
    if (value !== undefined) params.set(key, String(value))
  }

  const root = createRootRoute({
    component: () => (
      <>
        <ComposedSheetRoute workspace={WorkspaceStub} clients={fakeClients()} />
        <Toaster />
      </>
    ),
  })

  const sheet = createRoute({
    getParentRoute: () => root,
    path: '/sheets/$sheetId',
    validateSearch: (search): SheetPageSearch => search,
    beforeLoad: () => ({
      context: {
        user: { id: 'gareth', name: 'Gareth' },
        workspace: { id: 'ws', role: workspaceRole },
      },
    }),
  })

  const router = createRouter({
    routeTree: root.addChildren([sheet]),
    history: createMemoryHistory({
      initialEntries: [`/sheets/${SHEET_ID}?${params.toString()}`],
    }),
  })

  return renderRaw(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

afterEach(cleanup)

beforeEach(() => {
  workspaceProps = null
  mockSearchState = {}
  workspaceRole = 'owner'
  canEditProject = true
  reviewState = null
  instance = {
    id: SHEET_ID,
    workspaceId: WORKSPACE_ID,
    projectId: PROJECT_ID,
    notebookRecordId: null,
    sourceDefinitionVersionId: null,
    name: 'Composed assay sheet',
    description: null,
    lifecycle: 'active',
    revision: 3,
    state: validSheetInstanceState(),
    duplicatedFromInstanceId: null,
    createdAt: '2026-09-01T00:00:00.000Z',
    updatedAt: '2026-09-02T00:00:00.000Z',
    createdByUserId: null,
    updatedByUserId: null,
  } satisfies SheetInstance
})

describe('sheet deep link (NAV-02)', () => {
  it('hands the workspace the instance’s own project when the URL has no projectId', async () => {
    mockSearchState = {}

    renderRoute()

    expect(await screen.findByTestId('sheet-workspace')).toBeTruthy()
    await waitFor(() => expect(workspaceProps?.projectId).toBe(PROJECT_ID))
    expect(workspaceProps?.instanceId).toBe(SHEET_ID)

    expect(workspaceProps?.readOnly).toBe(false)
  })

  it('still uses the URL’s project when the instance carries none', async () => {
    mockSearchState = { projectId: URL_PROJECT_ID }
    instance = { ...instance!, projectId: null }

    renderRoute()

    await waitFor(() => expect(workspaceProps?.projectId).toBe(URL_PROJECT_ID))
    expect(workspaceProps?.readOnly).toBe(false)
  })
})

describe('who a sheet offers editing to', () => {
  beforeEach(() => {
    instance = { ...instance!, notebookRecordId: RECORD_ID }
  })

  it('lets a person who can edit the project edit the sheet', async () => {
    renderRoute()

    await waitFor(() => expect(workspaceProps?.readOnly).toBe(false))
  })

  it('is read-only for a person who can only read the project, whatever their role', async () => {
    canEditProject = false
    renderRoute()

    await screen.findByTestId('sheet-workspace')
    await screen.findByText('Viability after thaw')
    await waitFor(() => expect(workspaceProps?.readOnly).toBe(true))
  })

  it('is read-only for a sheet of its own in a project the person can only read', async () => {
    instance = { ...instance!, notebookRecordId: null }
    canEditProject = false
    renderRoute()

    await waitFor(() => expect(workspaceProps?.readOnly).toBe(true))
  })

  it('is read-only for a workspace viewer', async () => {
    workspaceRole = 'viewer'
    renderRoute()

    await screen.findByText('Viability after thaw')
    await waitFor(() => expect(workspaceProps?.readOnly).toBe(true))
  })

  it('is read-only while its experiment waits for review, and editable once it is sent back', async () => {
    reviewState = 'submitted'
    renderRoute()
    await screen.findByText('Viability after thaw')
    await waitFor(() => expect(workspaceProps?.readOnly).toBe(true))
    cleanup()

    reviewState = 'changes_requested'
    renderRoute()
    await waitFor(() => expect(workspaceProps?.readOnly).toBe(false))
  })
})

describe('sheet Share (QA2-sheets-2)', () => {
  beforeEach(() => {
    mockSearchState = {}
  })

  function stubClipboard(writeText: () => Promise<void>) {
    const mock = vi.fn(writeText)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: mock },
    })

    return mock
  }

  it('copies the deep link and confirms only after the clipboard write succeeds', async () => {
    const writeText = stubClipboard(async () => undefined)

    renderRoute()
    fireEvent.click(await screen.findByRole('button', { name: 'Share' }))

    expect(await screen.findByText('Link copied')).toBeTruthy()
    expect(writeText).toHaveBeenCalledWith(window.location.href)
  })

  it('says the copy failed instead of claiming success when the clipboard is blocked', async () => {
    stubClipboard(async () => {
      throw new Error('NotAllowedError')
    })

    renderRoute()
    fireEvent.click(await screen.findByRole('button', { name: 'Share' }))

    expect(
      await screen.findByText(
        'Couldn’t copy the link. Copy it from the address bar.',
      ),
    ).toBeTruthy()
    expect(screen.queryByText('Link copied')).toBeNull()
  })
})
