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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import type { ReagentMovement } from '#/lib/reagent-data'
import { LotPage } from './-lot-page'
import { movementChange } from './-lot-page-model'

const { state } = vi.hoisted(() => {
  const record = {
    id: 'lot-1',
    workspace_id: 'w1',
    project_id: null,
    folder_id: null,
    kind: 'material',
    identifier: 'MAT-0001',
    title: 'Tris buffer',
    status: 'available',
    tags: ['reagent'],
    structure_version: 1,
    metadata_version: 4,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-02-01T10:00:00Z',
    archived_at: null,
    deleted_at: null,
    created_by_user_id: 'u-1',
    updated_by_user_id: null,
    locked_at: null,
    locked_by_revision_id: null,
    properties: {
      supplier: 'Sigma',
      catalog_no: null,
      lot: 'L1',
      expiry: '2099-05-01',
      quantity: 5,
      unit: 'mL',
      storage: 'Shelf 2',
      low_stock_threshold: null,
      expiry_warning_days: null,
    },
    custom_fields: {
      initial_quantity: 6,
      received: '2026-01-01',
      released_by: null,
      released_at: null,
      certificate: null,
    },
  }

  const movements = [
    {
      id: 'm-2',
      workspace_id: 'w1',
      reagent_record_id: 'lot-1',
      operation: 'consume',
      quantity_delta: '1',
      resulting_quantity: '5',
      unit: 'mL',
      supplier: null,
      catalog_no: null,
      lot: null,
      expiry: null,
      reason: 'Used in EXP-0001',
      actor_user_id: 'u-1',
      created_at: '2026-02-01T10:00:00Z',
    },
    {
      id: 'm-1',
      workspace_id: 'w1',
      reagent_record_id: 'lot-1',
      operation: 'receive',
      quantity_delta: '6',
      resulting_quantity: '6',
      unit: 'mL',
      supplier: null,
      catalog_no: null,
      lot: null,
      expiry: null,
      reason: null,
      actor_user_id: 'u-1',
      created_at: '2026-01-01T10:00:00Z',
    },
  ]

  const safety = {
    record_id: 'lot-1',
    pictograms: ['GHS02'],
    signal_word: 'danger',
    hazard_statements: ['H225'],
    sds_file_object_id: null,
    updated_at: '2026-11-04T00:00:00Z',
    sds: null,
  }

  const lotState = {
    record,
    movements,
    safety,
    rpcCalls: new Array<{ name: string; args: unknown }>(),
  }

  const fakeFetch: typeof fetch = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = requestUrl(input)
      const path = url.pathname.replace(/^\/api\/db/, '')

      if (path.startsWith('/rpc/')) {
        const name = path.slice('/rpc/'.length)
        const args = requestBody(init)

        lotState.rpcCalls.push({ name, args })

        if (name === 'record_results')
          return Response.json({ total: 0, rows: [] })

        if (name === 'record_timeline') return Response.json([])

        return Response.json({})
      }

      if (path.startsWith('/records')) {
        const query = url.search

        if (query.includes('id=eq.f-1'))
          return Response.json([{ id: 'f-1', identifier: 'FILE-1' }])

        if (query.includes('identifier=eq.MAT-0001'))
          return Response.json([{ id: 'lot-1' }])

        return Response.json([lotState.record])
      }

      if (path.startsWith('/reagent_movements'))
        return Response.json(lotState.movements)

      if (path.startsWith('/material_safety'))
        return Response.json([lotState.safety])

      if (path.startsWith('/record_links')) {
        if (url.search.includes('link_type=eq.file'))
          return Response.json([{ target_record_id: 'f-1' }])

        return Response.json([])
      }

      if (path.startsWith('/file_objects'))
        return Response.json([
          { display_name: 'coa.pdf', media_type: 'application/pdf' },
        ])

      return Response.json([])
    },
  )

  vi.stubGlobal('fetch', fakeFetch)

  return { state: lotState }
})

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

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

beforeEach(() => {
  state.rpcCalls.length = 0
})

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  const root = createRootRoute({ component: () => <Outlet /> })

  const page = createRoute({
    getParentRoute: () => root,
    path: '/materials/$lotId',
    component: () => <LotPage resolveUserNames={async () => ({})} />,
  })

  const router = createRouter({
    routeTree: root.addChildren([page]),
    context: {
      auth: {
        user: { id: 'u-1', name: 'Ada L.', email: 'ada@example.com' },
        workspace: { id: 'w1', slug: 'lab', name: 'Lab', role: 'owner' },
        workspaces: [],
        timeZone: 'UTC',
        collaborationEnabled: false,
      },
    },
    history: createMemoryHistory({ initialEntries: ['/materials/lot-1'] }),
  })

  return render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

describe('lot page', () => {
  it('shows the hazards of the material', async () => {
    renderPage()
    expect(
      (await screen.findAllByRole('img', { name: 'Flammable' })).length,
    ).toBeGreaterThan(0)
    expect(await screen.findByText('H225')).toBeTruthy()
    expect(screen.getByText('Highly flammable liquid and vapour')).toBeTruthy()
  })

  it('lists the ledger and the certificate', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('tab', { name: /Ledger/ }))
    expect(await screen.findByText('Used in EXP-0001')).toBeTruthy()
    expect(screen.getByText('−1 mL')).toBeTruthy()
    expect(screen.getByText('+6 mL')).toBeTruthy()

    await user.click(screen.getByRole('tab', { name: 'Details' }))
    expect(await screen.findByText('coa.pdf')).toBeTruthy()
  })

  it('records a use as a consume movement', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Use' }))
    await user.type(screen.getByLabelText(/Quantity/), '2')
    await user.click(screen.getAllByRole('button', { name: 'Use' }).at(-1)!)
    await waitFor(() =>
      expect(state.rpcCalls).toContainEqual({
        name: 'record_reagent_movement',
        args: expect.objectContaining({
          p_reagent_record_id: 'lot-1',
          p_operation: 'consume',
          p_quantity_delta: 2,
          p_expected_metadata_version: 4,
        }),
      }),
    )
  })

  it('refuses more than is left', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Use' }))
    await user.type(screen.getByLabelText(/Quantity/), '9')
    await user.click(screen.getAllByRole('button', { name: 'Use' }).at(-1)!)
    expect(await screen.findByText(/Only 5 mL is left/)).toBeTruthy()
    expect(state.rpcCalls).not.toContainEqual(
      expect.objectContaining({ name: 'record_reagent_movement' }),
    )
  })

  it('states a movement that moves no stock as a dash', () => {
    const quarantine: ReagentMovement = {
      id: 'm-0',
      reagentRecordId: 'lot-1',
      operation: 'quarantine',
      quantityDelta: 0,
      resultingQuantity: 5,
      unit: 'mL',
      supplier: null,
      catalogNo: null,
      lot: null,
      expiry: null,
      reason: null,
      actorUserId: 'u-1',
      createdAt: '2026-02-01T10:00:00Z',
    }

    expect(movementChange(quarantine)).toBe('—')
  })
})
