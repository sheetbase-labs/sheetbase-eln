import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { ApprovalRequest } from '#/lib/approval-requests'
import type { DataClient } from '#/lib/data-client'
import type { JsonObject } from '#/lib/workspace-admin'
import {
  ColumnPromotionsPanel,
  promotionNextStep,
} from './column-promotions-panel'

const PROMO = '00000000-0000-4000-8000-0000000000a1'
const SHEET = '00000000-0000-4000-8000-0000000000b1'
const ASKER = 'user-asker'
const STEWARD = 'user-steward'

let requests: ApprovalRequest[] = []

interface ApplyResult {
  applied: boolean
  datasetId?: string
}

let applied: ApplyResult = { applied: false }

const rpcCalls: Array<{ name: string; args: JsonObject }> = []

function request(over: Partial<ApprovalRequest>): ApprovalRequest {
  return {
    id: 'req-1',
    workspace_id: 'ws',
    object_kind: 'column_promotion',
    object_id: PROMO,
    object_revision: null,
    required_approver_roles: ['steward'],
    required_approvals: 1,
    require_independence: true,
    state: 'pending',
    reason: null,
    decision_reason: null,
    approved_by_user_ids: [],
    submitted_by_user_id: ASKER,
    submitted_at: '2026-01-01T00:00:00Z',
    decided_by_user_id: null,
    decided_at: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...over,
  }
}

function promotion() {
  return {
    id: PROMO,
    sheet_instance_id: SHEET,
    field_id: 'f1',
    target: 'dataset_schema',
    schema_definition_id: null,
    schema_version_id: 'sv',
    model_key: null,
    state: 'pending',
    approval_request_id: 'req-1',
    reason: 'Share the readings',
    requested_by_user_id: ASKER,
    requested_at: '2026-01-01T00:00:00Z',
    decided_at: null,
  }
}

// SAFETY: the panel reads and writes through these approved-column client methods only.
const client: DataClient = {
  list: async (resource: string) => {
    if (resource === 'column_promotions') return [promotion()]

    if (resource === 'approval_requests') return requests

    return []
  },
  rpc: async (name: string, args: JsonObject) => {
    rpcCalls.push({ name, args })

    if (name === 'apply_column_promotion') return applied

    const found = requests.at(0)

    return found ? { ...found, state: 'approved' } : null
  },
} as DataClient

function withRequests(next: ApprovalRequest[]) {
  requests = next
}

async function mount(user: string, role: string) {
  const root = createRootRoute()

  const dataset = createRoute({
    getParentRoute: () => root,
    path: '/datasets/$datasetId',
    component: () => null,
  })

  const index = createRoute({
    getParentRoute: () => root,
    path: '/',
    component: () => (
      <ColumnPromotionsPanel
        role={role}
        user={{ id: user, name: user }}
        client={client}
      />
    ),
  })

  const router = createRouter({
    routeTree: root.addChildren([dataset, index]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })

  await router.load()

  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )

  return router
}

beforeEach(() => {
  requests = []
  applied = { applied: false }
  rpcCalls.length = 0
})

afterEach(cleanup)

describe('promotionNextStep', () => {
  it('lets an independent steward decide and makes the asker wait', () => {
    const pending = request({})
    expect(promotionNextStep(pending, STEWARD, 'steward', ASKER)).toBe('decide')
    expect(promotionNextStep(pending, ASKER, 'steward', ASKER)).toBe('waiting')
  })

  it('offers apply after approval and settle after a return', () => {
    expect(
      promotionNextStep(
        request({ state: 'approved' }),
        ASKER,
        'scientist',
        ASKER,
      ),
    ).toBe('apply')
    expect(
      promotionNextStep(
        request({ state: 'returned' }),
        ASKER,
        'scientist',
        ASKER,
      ),
    ).toBe('settle')
    expect(promotionNextStep(null, ASKER, 'scientist', ASKER)).toBe('none')
  })
})

describe('ColumnPromotionsPanel', () => {
  it('names who must decide when the viewer cannot', async () => {
    withRequests([request({})])
    await mount(ASKER, 'scientist')
    expect(await screen.findByText(/Waiting for Steward/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()
  })

  it('lets the steward approve', async () => {
    const user = userEvent.setup()
    withRequests([request({})])
    await mount(STEWARD, 'steward')
    await user.click(await screen.findByRole('button', { name: 'Approve' }))
    await user.click(screen.getAllByRole('button', { name: 'Approve' }).at(-1)!)

    await waitFor(() =>
      expect(rpcCalls).toContainEqual({
        name: 'approve_approval_request',
        args: { p_request_id: 'req-1', p_reason: null },
      }),
    )
  })

  it('applies an approved promotion and lands on the dataset', async () => {
    const user = userEvent.setup()
    applied = { applied: true, datasetId: 'ds-7' }
    withRequests([request({ state: 'approved' })])
    const router = await mount(ASKER, 'scientist')
    await user.click(
      await screen.findByRole('button', { name: 'Add to dataset' }),
    )
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/datasets/ds-7'),
    )
  })
})
