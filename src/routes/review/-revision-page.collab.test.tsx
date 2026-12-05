import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import type { ReactNode } from 'react'
import type { z } from 'zod'

import { ReviewWorkspaceRoute } from './-revision-page'
import { Route } from './$revisionId'
import { ShortcutProvider } from '#/components/shortcuts/shortcut-provider'
import { CollaborationEnabledContext } from '#/lib/collaboration/collaboration-enabled'
import { CollabProvider } from '#/lib/collaboration/provider'
import { RoomProviderContext } from '#/lib/collaboration/room-hooks'
import { RoomReadyContext } from '#/components/collaboration/room-ready'

interface HoistedState {
  collaborationEnabled: boolean
  tab: string
}

const h: HoistedState = {
  collaborationEnabled: true,
  tab: 'diff',
}

const WS_ID = '11111111-1111-4111-8111-111111111111'
const RECORD_ID = '22222222-2222-4222-8222-222222222222'
const REVISION_ID = '33333333-3333-4333-8333-333333333333'
const SUBMISSION_ID = '55555555-5555-4555-8555-555555555555'
const USER_ID = '44444444-4444-4444-8444-444444444444'

const revisionRow = {
  id: REVISION_ID,
  record_id: RECORD_ID,
  superseded_by_revision_id: null,
  integrity_digest: 'a'.repeat(64),
  reason: 'Add titration controls',
  created_at: '2026-08-01T00:00:00Z',
  created_by_user_id: USER_ID,
  canonical_snapshot: {
    formatVersion: 1,
    record: {
      id: RECORD_ID,
      identifier: 'REC-001',
      title: 'Titration curve',
      kind: 'experiment',
      status: 'in-progress',
      tags: [],
      properties: {},
      structureVersion: 1,
      metadataVersion: 1,
      createdAt: '2026-08-01T00:00:00Z',
      updatedAt: '2026-08-01T00:00:00Z',
      archivedAt: null,
      deletedAt: null,
      createdByUserId: USER_ID,
      updatedByUserId: null,
      lockedAt: null,
      lockedByRevisionId: null,
      projectId: null,
    },
    blocks: [],
    links: [],
    scientificTables: [],
    formulas: [],
    files: [],
  },
}

const recordRow = {
  id: RECORD_ID,
  workspace_id: WS_ID,
  identifier: 'REC-001',
  title: 'Titration curve',
  kind: 'experiment',
  locked_at: null,
  locked_by_revision_id: null,
  project_id: null,
  status: 'in-progress',
  tags: [],
  properties: {},
  structure_version: 1,
  metadata_version: 1,
  created_at: '2026-08-01T00:00:00Z',
  updated_at: '2026-08-01T00:00:00Z',
  archived_at: null,
  deleted_at: null,
  created_by_user_id: USER_ID,
  updated_by_user_id: null,
}

const submissionRow = {
  id: SUBMISSION_ID,
  workspace_id: WS_ID,
  revision_id: REVISION_ID,
  record_id: RECORD_ID,
  state: 'submitted',
  assigned_reviewer_user_ids: [USER_ID],
  submitted_by_user_id: USER_ID,
  submitted_at: '2026-08-01T00:00:00Z',
  workflow_definition_key: 'standard-review',
}

const commentRow = {
  id: '66666666-6666-4666-8666-666666666666',
  workspace_id: WS_ID,
  revision_id: REVISION_ID,
  record_id: null,
  sheet_instance_id: null,
  root_id: '66666666-6666-4666-8666-666666666666',
  parent_id: null,
  target_kind: 'revision',
  target: {},
  body: 'Check the titration.',
  mentions: [],
  state: 'open',
  resolved_at: null,
  resolved_by_user_id: null,
  author_user_id: USER_ID,
  created_at: '2026-11-28T10:00:00Z',
  updated_at: '2026-11-28T10:00:00Z',
}

type Json = z.core.util.JSONType

interface TransportState {
  rowsByResource: Record<string, Json[]>
  rpcAnswers: Record<string, Json>
}

const transport = vi.hoisted(() => {
  const state: TransportState = {
    rowsByResource: {},
    rpcAnswers: {},
  }

  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = new URL(
      input instanceof Request ? input.url : String(input),
      'http://localhost',
    )

    if (url.pathname.startsWith('/api/db/rpc/')) {
      const name = url.pathname.slice('/api/db/rpc/'.length)

      return Response.json(state.rpcAnswers[name] ?? null)
    }

    const resource = url.pathname.slice('/api/db/'.length)

    return Response.json(state.rowsByResource[resource] ?? [])
  })

  return state
})

const rowsByResource = {
  revisions: [revisionRow],
  review_submissions: [submissionRow],
  review_decisions: [],
  review_check_results: [],
  comments: [commentRow],
  records: [recordRow],
  projects: [],
  signatures: [],
  signature_witness_requests: [],
  revision_sheet_evidence: [],
  workspace_settings: [],
} satisfies Record<string, Json[]>

const rpcAnswers = {
  record_comments: [],
  record_timeline: [],
  is_workspace_writer: false,
  workspace_signature_certifications: [],
} satisfies Record<string, Json>

Object.assign(transport.rowsByResource, rowsByResource)

Object.assign(transport.rpcAnswers, rpcAnswers)

class FakeWebSocket {
  static readonly OPEN = 1
  readyState = FakeWebSocket.OPEN
  onopen: (() => void) | null = null
  onmessage: (() => void) | null = null
  onclose: (() => void) | null = null
  onerror: (() => void) | null = null
  send() {}
  close() {}
}

let provider: CollabProvider

function FakeRoom({
  children,
}: {
  roomId: string | null
  children: ReactNode
}) {
  return (
    <RoomReadyContext.Provider value>
      <RoomProviderContext.Provider value={provider}>
        {children}
      </RoomProviderContext.Provider>
    </RoomReadyContext.Provider>
  )
}

beforeAll(() => {
  vi.stubGlobal('WebSocket', FakeWebSocket)
  provider = new CollabProvider('ws://localhost/api/collaboration/ws')
})

afterAll(() => {
  vi.unstubAllGlobals()
})

afterEach(() => {
  cleanup()
  h.collaborationEnabled = true
  h.tab = 'diff'
  provider.awareness.states.clear()
})

function renderWorkspace(withShortcuts = false) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  const root = createRootRoute()

  const review = createRoute({
    getParentRoute: () => root,
    path: '/review/$revisionId',
    component: () => <ReviewWorkspaceRoute room={FakeRoom} />,
    validateSearch: Route.options.validateSearch,
  })

  const catchAll = createRoute({
    getParentRoute: () => root,
    path: '/$',
    component: () => null,
  })

  const router = createRouter({
    routeTree: root.addChildren([review, catchAll]),
    history: createMemoryHistory({
      initialEntries: [`/review/${REVISION_ID}?tab=${h.tab}`],
    }),
    context: {
      auth: {
        user: { id: USER_ID, name: 'Rae Reviewer', email: 'rae@example.com' },
        workspace: { id: WS_ID, name: 'Lab', role: 'scientist' },
      },
    },
  })

  const element = (
    <QueryClientProvider client={client}>
      <CollaborationEnabledContext.Provider value={h.collaborationEnabled}>
        <RouterProvider router={router} />
      </CollaborationEnabledContext.Provider>
    </QueryClientProvider>
  )

  return render(
    withShortcuts ? (
      <ShortcutProvider definitions={[]}>{element}</ShortcutProvider>
    ) : (
      element
    ),
  )
}

describe('review workspace collaboration gating', () => {
  it('replies and focuses only the owning comments panel with two workspaces mounted', async () => {
    h.tab = 'comments'
    const first = renderWorkspace()
    const second = renderWorkspace(true)
    await within(first.container).findByRole('button', {
      name: 'Reply to thread',
    })
    await within(second.container).findByRole('button', {
      name: 'Reply to thread',
    })

    fireEvent.keyDown(document.body, { key: 'r' })
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve))
    })

    const reply = within(second.container).getByRole('textbox', {
      name: 'Reply body',
    })

    expect(document.activeElement).toBe(reply)
    expect(
      within(first.container).queryByRole('textbox', { name: 'Reply body' }),
    ).toBeNull()
    expect(
      within(first.container).getByRole('button', { name: 'Reply to thread' }),
    ).toBeTruthy()
  })

  it('renders the workspace unchanged when collaboration is disabled', async () => {
    h.collaborationEnabled = false

    renderWorkspace()

    expect(
      (await screen.findAllByText('Titration curve')).length,
    ).toBeGreaterThan(0)

    expect(screen.queryByRole('group', { name: /here/ })).toBeNull()
  })

  it('shows peer presence in the header when enabled', async () => {
    provider.awareness.states.set(2, {
      user: { id: 'peer-1', name: 'Ada Analyst' },
      presence: {},
    })

    renderWorkspace()

    await screen.findAllByText('Titration curve')

    const stack = await screen.findByRole('group', { name: '1 here' })
    expect(within(stack).getByTitle('Ada Analyst')).toBeTruthy()
  })
})
