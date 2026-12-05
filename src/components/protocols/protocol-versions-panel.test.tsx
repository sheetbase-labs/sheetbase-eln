import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'

import { createDataClient } from '#/lib/data-client'
import type { ProtocolVersion } from '#/lib/controlled-protocols'
import { ProtocolVersionsPanel } from './protocol-versions-panel'

const WS = '00000000-0000-4000-8000-000000000001'
const RECORD = '00000000-0000-4000-8000-000000000002'
const V2 = '00000000-0000-4000-8000-000000000012'
const V1 = '00000000-0000-4000-8000-000000000011'
const REQ = '00000000-0000-4000-8000-000000000099'

let versions: ProtocolVersion[] = []
let requests: object[] = []
let decisions: object[] = []
let rpcCalls: { name: string; args: unknown }[] = []

function version(over: Partial<ProtocolVersion>): ProtocolVersion {
  return {
    id: V1,
    workspace_id: WS,
    protocol_record_id: RECORD,
    version: 1,
    status: 'effective',
    effective_at: '2026-09-02T00:00:00+00:00',
    review_due_at: null,
    change_summary: 'First issue.',
    created_by_user_id: 'sam',
    created_at: '2026-08-28T00:00:00+00:00',
    ...over,
  }
}

function pendingIndex(roles: { role: string }[] = []) {
  const request = {
    id: REQ,
    workspace_id: WS,
    object_kind: 'protocol_revision',
    object_id: V2,
    object_revision: null,
    state: 'pending',
    required_approver_roles: [
      'admin',
      'owner',
      'reviewer',
      'scientist',
      'steward',
    ],
    required_approvals: 2,
    require_independence: true,
    reason: 'Tighter hold',
    decision_reason: null,
    approved_by_user_ids: [],
    submitted_by_user_id: 'sam',
    submitted_at: '2026-09-01T00:00:00+00:00',
    decided_by_user_id: null,
    decided_at: null,
    created_at: '2026-09-01T00:00:00+00:00',
    updated_at: '2026-09-01T00:00:00+00:00',
  }

  const rows = roles.map((d, i) => ({
    id: `d${i}`,
    request_id: REQ,
    decision: 'approved',
    role: d.role,
    user_id: `u${i}`,
    reason: null,
    created_at: '2026-09-02T00:00:00+00:00',
  }))

  requests = [request]

  return rows
}

function requestUrl(input: RequestInfo | URL): URL {
  if (input instanceof Request) return new URL(input.url, 'http://x')

  if (input instanceof URL) return input

  return new URL(input, 'http://x')
}

function requestBody(init?: RequestInit) {
  const body = z.string().safeParse(init?.body)

  return z
    .record(z.string(), z.json())
    .parse(body.success ? JSON.parse(body.data) : {})
}

function client() {
  return createDataClient(async (input, init) => {
    const url = requestUrl(input)
    const path = url.pathname.replace(/^\/api\/db/, '')

    if (path.startsWith('/rpc/')) {
      const name = path.slice('/rpc/'.length)
      const args = requestBody(init)

      rpcCalls.push({ name, args })

      if (name === 'create_protocol_version')
        return Response.json(
          version({ id: V2, version: 2, status: 'draft', effective_at: null }),
        )

      if (name === 'set_protocol_version_status')
        return Response.json(
          version({
            id: V2,
            version: 2,
            status: 'in_review',
            effective_at: null,
          }),
        )

      return Response.json({})
    }

    if (path.startsWith('/protocol_versions')) return Response.json(versions)

    if (path.startsWith('/approval_requests')) return Response.json(requests)

    if (path.startsWith('/approval_request_decisions'))
      return Response.json(decisions)

    return Response.json([])
  })
}

afterEach(cleanup)

beforeEach(() => {
  versions = [version({ id: V1, version: 1 })]

  requests = []

  decisions = []

  rpcCalls = []
})

function renderPanel(role: string, userId = 'me') {
  const dataClient = client()

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  const root = createRootRoute({ component: () => <Outlet /> })

  const page = createRoute({
    getParentRoute: () => root,
    path: '/',
    component: () => (
      <ProtocolVersionsPanel
        protocolRecordId={RECORD}
        workspaceId={WS}
        role={role}
        user={{ id: userId, name: 'Me' }}
        client={dataClient}
        resolveUserNames={async () => ({})}
      />
    ),
  })

  const router = createRouter({
    routeTree: root.addChildren([page]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })

  const view = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )

  return view
}

describe('ProtocolVersionsPanel', () => {
  it('offers Start experiment on the effective version', async () => {
    renderPanel('scientist')
    expect(await screen.findByText('v1 is the effective version.')).toBeTruthy()
    const start = screen.getAllByText('Start experiment')
    expect(start.length).toBeGreaterThan(0)
  })

  it('submits the current text as a new version with the change summary', async () => {
    const user = userEvent.setup()
    renderPanel('scientist')
    await user.click(
      await screen.findByRole('button', {
        name: 'Submit the current text as a new version',
      }),
    )
    await user.type(
      await screen.findByLabelText(/What changed/),
      'Tighter hold',
    )
    await user.click(
      screen.getByRole('button', { name: 'Submit for approval' }),
    )
    await waitFor(() =>
      expect(rpcCalls).toContainEqual({
        name: 'create_protocol_version',
        args: expect.objectContaining({
          p_protocol_record_id: RECORD,
          p_change_summary: 'Tighter hold',
        }),
      }),
    )
    expect(rpcCalls).toContainEqual({
      name: 'submit_approval_request',
      args: expect.objectContaining({
        p_workspace_id: WS,
        p_reason: 'Tighter hold',
      }),
    })
  })

  it('hides the submit action from a viewer', async () => {
    renderPanel('viewer')
    await screen.findByText('v1 is the effective version.')
    expect(
      screen.queryByRole('button', {
        name: 'Submit the current text as a new version',
      }),
    ).toBeNull()
  })

  it('gives technical reviewers the Approve action first, QA only after', async () => {
    versions = [
      version({ id: V2, version: 2, status: 'in_review', effective_at: null }),
      version({ id: V1, version: 1 }),
    ]
    decisions = pendingIndex()
    const first = renderPanel('reviewer')
    await screen.findByText(/Waiting for technical review/)
    expect(screen.queryByRole('button', { name: /^Approve/ })).toBeNull()
    first.unmount()

    renderPanel('steward')
    expect(await screen.findByRole('button', { name: 'Approve' })).toBeTruthy()
  })

  it('lets QA approve and release once technical review is done', async () => {
    versions = [
      version({ id: V2, version: 2, status: 'in_review', effective_at: null }),
    ]
    decisions = pendingIndex([{ role: 'steward' }])
    renderPanel('reviewer')
    expect(
      await screen.findByRole('button', { name: 'Approve and release' }),
    ).toBeTruthy()
    expect(
      screen.getByText(/Technical review done; waiting for final approval/),
    ).toBeTruthy()
  })

  it('does not offer the author their own version to approve', async () => {
    versions = [
      version({ id: V2, version: 2, status: 'in_review', effective_at: null }),
    ]
    decisions = pendingIndex()
    renderPanel('steward', 'sam')
    await screen.findByText(/Waiting for technical review/)
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()
  })
})
