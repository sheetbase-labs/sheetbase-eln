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
  render as renderRaw,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { choose } from '../../tests/unit/picker'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { pickDayIn } from '#/components/ui/pick-day-test-helper'
import type { DataClient } from '#/lib/data-client'
import type { Reagent } from '#/lib/reagent-data'
import type { RecordWire } from '#/lib/notebook-data'
import type { JsonObject } from '#/lib/workspace-admin'
import { MaterialsRoute } from './-materials-page'
import type { MaterialTab } from './-materials-page'

interface MaterialsSearch {
  q?: string
  tab?: MaterialTab
  selected?: string
  new?: true
}

const fixtures = vi.hoisted(() => {
  const reagents: Reagent[] = []

  // SAFETY: starts empty; a test sets the error the next movement refuses with.
  return { reagents, movementError: null as Error | null }
})

let initialSearch: MaterialsSearch = {}

const PROJECT_ID = '00000000-0000-4000-8000-000000000321'

function makeReagent(overrides: Partial<Reagent> = {}): Reagent {
  return {
    id: 'mat-1',
    identifier: 'MAT-0001',
    title: 'Filter train B',
    status: 'available',
    tags: [],
    projectId: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    archivedAt: null,
    metadataVersion: 1,
    category: '',
    supplier: 'Sigma',
    catalogNo: null,
    lot: 'L1',
    expiry: '2027-05-01',
    quantity: 5,
    initialQuantity: 6,
    unit: 'mL',
    storage: 'Shelf 2',
    received: '2026-01-01',
    releasedBy: null,
    releasedAt: null,
    certificate: null,
    lowStockThreshold: null,
    expiryWarningDays: null,
    record: {
      id: 'mat-1',
      projectId: null,
      kind: 'material',
      identifier: 'MAT-0001',
      title: 'Filter train B',
      status: 'available',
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
    },
    ...overrides,
  }
}

function wire(row: Reagent): RecordWire {
  return {
    id: row.id,
    workspace_id: 'ws-1',
    project_id: row.projectId,
    folder_id: null,
    kind: 'material',
    identifier: row.identifier,
    title: row.title,
    status: row.status,
    tags: row.tags,
    structure_version: 1,
    metadata_version: row.metadataVersion,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    archived_at: row.archivedAt,
    deleted_at: null,
    created_by_user_id: 'u1',
    updated_by_user_id: null,
    properties: {
      supplier: row.supplier,
      catalog_no: row.catalogNo,
      lot: row.lot,
      expiry: row.expiry,
      quantity: row.quantity,
      unit: row.unit,
      storage: row.storage,
      low_stock_threshold: row.lowStockThreshold,
      expiry_warning_days: row.expiryWarningDays,
    },
    custom_fields: {
      initial_quantity: row.initialQuantity,
      received: row.received,
      released_by: row.releasedBy,
      released_at: row.releasedAt,
      certificate: row.certificate,
    },
    locked_at: null,
    locked_by_revision_id: null,
  }
}

interface RpcCall {
  name: string
  args: JsonObject
}

function asRows<T>(rows: unknown[]): T[] {
  // SAFETY: the fixtures are the wire rows the production parsers accept.
  return rows as T[]
}

function asValue<T>(read: () => object | null): T {
  // SAFETY: each fake branch returns the shape its caller parses.
  return read() as T
}

function fakeClient(): DataClient & { rpcs: RpcCall[] } {
  const rpcs: RpcCall[] = []

  const list = async <T,>(resource: string, query = ''): Promise<T[]> => {
    if (resource === 'records')
      return asRows<T>(
        query.includes('status=eq.archived') ? [] : fixtures.reagents.map(wire),
      )

    if (resource === 'material_safety') return []

    if (resource === 'projects')
      return asRows<T>([
        { id: PROJECT_ID, title: 'Project A', archived_at: null },
      ])

    return []
  }

  const rpc = async <T,>(name: string, args: JsonObject): Promise<T> => {
    rpcs.push({ name, args })

    if (name === 'my_project_permissions')
      return asValue<T>(() => [
        {
          project_id: PROJECT_ID,
          access_level: 'editor',
          can_view: true,
          can_edit: true,
          can_review: false,
          client_portal: false,
          can_manage: false,
        },
      ])

    if (name === 'workspace_members_list') return asValue<T>(() => [])

    if (name === 'record_reagent_movement' && fixtures.movementError)
      throw fixtures.movementError

    if (name === 'create_model_record')
      return asValue<T>(() =>
        wire(makeReagent({ id: 'mat-9', identifier: 'MAT-0009' })),
      )

    return asValue<T>(() => null)
  }

  return {
    rpcs,
    list,
    rpc,
    count: async () => 0,
    insert: async <T,>() => asValue<T>(() => null),
    patch: async <T,>() => asRows<T>([]),
    remove: async () => [],
  }
}

function rpcNamed(client: ReturnType<typeof fakeClient>, name: string) {
  return client.rpcs.find((call) => call.name === name)
}

let activeClient: ReturnType<typeof fakeClient>

function renderRoute() {
  activeClient = fakeClient()

  const params = new URLSearchParams()

  for (const [key, value] of Object.entries(initialSearch)) {
    if (value !== undefined) params.set(key, String(value))
  }

  const root = createRootRoute({
    beforeLoad: () => ({
      auth: {
        workspace: { id: 'ws-1', role: 'owner' },
        user: { id: 'u1', name: 'Gareth' },
      },
    }),
  })

  const materials = createRoute({
    getParentRoute: () => root,
    path: '/materials',
    validateSearch: (search): MaterialsSearch => search,
    component: () => (
      <MaterialsRoute
        client={activeClient}
        projects={new Map([[PROJECT_ID, 'Project A']])}
      />
    ),
  })

  const router = createRouter({
    routeTree: root.addChildren([materials]),
    history: createMemoryHistory({
      initialEntries: [`/materials?${params.toString()}`],
    }),
  })

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })

  renderRaw(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )

  return router
}

afterEach(cleanup)

beforeEach(() => {
  initialSearch = { selected: 'mat-1' }
  fixtures.reagents = [makeReagent()]
  fixtures.movementError = null
})

describe('materials inspector', () => {
  it('stays shut until a lot is picked', async () => {
    initialSearch = {}
    renderRoute()

    expect(await screen.findAllByText('MAT-0001')).not.toHaveLength(0)
    expect(
      screen.queryByRole('button', { name: 'Register replacement lot' }),
    ).toBeNull()
  })

  it('offers one replacement-lot action', async () => {
    renderRoute()

    expect(await screen.findAllByText('MAT-0001')).not.toHaveLength(0)
    expect(
      screen.getAllByRole('button', { name: 'Register replacement lot' }),
    ).toHaveLength(1)
  })

  it('heads its inspector sections at H2, with no skipped level', async () => {
    renderRoute()

    expect(
      await screen.findByRole('heading', { level: 2, name: 'Lot' }),
    ).toBeTruthy()
    expect(screen.queryByRole('heading', { level: 3 })).toBeNull()
  })
})

describe('materials toolbar', () => {
  it('reorders the lots the route fetched when a column header is clicked', async () => {
    const user = userEvent.setup()
    fixtures.reagents = [
      makeReagent({
        id: 'mat-1',
        identifier: 'MAT-0001',
        expiry: '2027-05-01',
      }),
      makeReagent({
        id: 'mat-2',
        identifier: 'MAT-0002',
        expiry: '2027-01-15',
      }),
    ]
    renderRoute()

    expect(await screen.findAllByText('MAT-0002')).not.toHaveLength(0)
    const table = screen.getByRole('table', { name: 'Material lots' })

    const ids = () =>
      within(table)
        .getAllByText(/^MAT-\d+$/)
        .map((cell) => cell.textContent)

    expect(ids()).toEqual(['MAT-0002', 'MAT-0001'])

    await user.click(within(table).getByRole('button', { name: 'ID' }))

    await waitFor(() => expect(ids()).toEqual(['MAT-0001', 'MAT-0002']))
  })
})

describe('receive lot dialog', () => {
  it('opens from the header on the selected material and does not offer a new one', async () => {
    const user = userEvent.setup()
    renderRoute()

    await screen.findAllByText('MAT-0001')
    await user.click(screen.getByRole('button', { name: 'Receive lot' }))
    const dialog = await screen.findByRole('dialog', { name: 'Receive lot' })

    expect(within(dialog).queryByLabelText(/^Material \*/)).toBeNull()
    expect(within(dialog).getByLabelText(/Quantity/)).toBeTruthy()
    expect(within(dialog).queryByText('A new lot')).toBeNull()
  })

  it('explains a refused receive with no quantity', async () => {
    const user = userEvent.setup()
    renderRoute()

    await screen.findAllByText('MAT-0001')
    await user.click(screen.getByRole('button', { name: 'Receive stock' }))
    await user.click(screen.getByRole('button', { name: 'Receive' }))

    expect(rpcNamed(activeClient, 'record_reagent_movement')).toBeUndefined()
    expect(
      screen.getByText('Enter the quantity received, greater than zero.'),
    ).toBeTruthy()
    expect(screen.getByLabelText(/Quantity/).getAttribute('aria-invalid')).toBe(
      'true',
    )
  })

  it('explains a refused receive of zero', async () => {
    const user = userEvent.setup()
    renderRoute()

    await screen.findAllByText('MAT-0001')
    await user.click(screen.getByRole('button', { name: 'Receive stock' }))
    await user.type(screen.getByLabelText(/Quantity/), '0')
    await user.click(screen.getByRole('button', { name: 'Receive' }))

    expect(rpcNamed(activeClient, 'record_reagent_movement')).toBeUndefined()
    expect(
      screen.getByText('Enter the quantity received, greater than zero.'),
    ).toBeTruthy()
  })

  it('receives a positive quantity', async () => {
    const user = userEvent.setup()
    renderRoute()

    await screen.findAllByText('MAT-0001')
    await user.click(screen.getByRole('button', { name: 'Receive stock' }))
    await user.type(screen.getByLabelText(/Quantity/), '3')
    await user.click(screen.getByRole('button', { name: 'Receive' }))

    await waitFor(() =>
      expect(
        rpcNamed(activeClient, 'record_reagent_movement')?.args,
      ).toMatchObject({
        p_operation: 'receive',
        p_quantity_delta: 3,
      }),
    )
  })
})

describe('instant lot movements', () => {
  it('opens the receive dialog again with what was typed when the server refuses', async () => {
    const user = userEvent.setup()
    fixtures.movementError = new Error('cannot receive a quarantined reagent')
    renderRoute()

    await screen.findAllByText('MAT-0001')
    await user.click(screen.getByRole('button', { name: 'Receive stock' }))
    await user.type(screen.getByLabelText(/Quantity/), '3')
    await user.click(screen.getByRole('button', { name: 'Receive' }))

    const dialog = await screen.findByRole('dialog', { name: 'Receive lot' })

    expect(within(dialog).getByLabelText(/Quantity/)).toHaveProperty(
      'value',
      '3',
    )
  })
})

/** Picks the 15th of the month `months` away from today, whatever today is. */
async function pickDay(
  user: ReturnType<typeof userEvent.setup>,
  label: RegExp,
  months: number,
) {
  const target = new Date()

  target.setDate(1)
  target.setMonth(target.getMonth() + months)

  const day = `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-15`

  await pickDayIn(user, screen.getByRole('button', { name: label }), day)
}

describe('replacement lot dialog', () => {
  it('refuses a past expiry with a message', async () => {
    const user = userEvent.setup()
    renderRoute()

    await screen.findAllByText('MAT-0001')
    await user.click(
      screen.getByRole('button', { name: 'Register replacement lot' }),
    )
    await user.type(screen.getByLabelText(/Lot number/), 'LOT-B')
    await pickDay(user, /^Expiry/, -1)
    await user.type(screen.getByLabelText(/Quantity/), '4')
    await user.click(screen.getByRole('button', { name: 'Register' }))

    expect(rpcNamed(activeClient, 'register_replacement_lot')).toBeUndefined()
    expect(screen.getByText('The expiry must be today or later.')).toBeTruthy()
  })

  it('explains a missing quantity instead of returning silently', async () => {
    const user = userEvent.setup()
    renderRoute()

    await screen.findAllByText('MAT-0001')
    await user.click(
      screen.getByRole('button', { name: 'Register replacement lot' }),
    )
    await user.type(screen.getByLabelText(/Lot number/), 'LOT-B')
    await pickDay(user, /^Expiry/, 1)
    await user.click(screen.getByRole('button', { name: 'Register' }))

    expect(rpcNamed(activeClient, 'register_replacement_lot')).toBeUndefined()
    expect(screen.getByText('Enter a quantity greater than zero.')).toBeTruthy()
  })

  it('registers a replacement lot with a future expiry', async () => {
    const user = userEvent.setup()
    renderRoute()

    await screen.findAllByText('MAT-0001')
    await user.click(
      screen.getByRole('button', { name: 'Register replacement lot' }),
    )
    await user.type(screen.getByLabelText(/Lot number/), 'LOT-B')
    await pickDay(user, /^Expiry/, 1)
    await user.type(screen.getByLabelText(/Quantity/), '4')
    await user.click(screen.getByRole('button', { name: 'Register' }))

    await waitFor(() =>
      expect(
        rpcNamed(activeClient, 'register_replacement_lot')?.args,
      ).toMatchObject({
        p_lot: 'LOT-B',
        p_expiry: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        p_quantity: 4,
      }),
    )
  })
})

describe('adding a material', () => {
  it('offers Add material on an empty registry and creates the material', async () => {
    fixtures.reagents = []
    const user = userEvent.setup()
    renderRoute()

    expect(await screen.findByText('No lots in stock')).toBeTruthy()

    expect(screen.queryByRole('button', { name: 'Receive stock' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Add material' }))
    const dialog = await screen.findByRole('dialog', { name: 'New material' })
    await choose(user, /^Project/, 'Project A')
    await user.type(within(dialog).getByLabelText(/Material/), 'Sodium acetate')
    await user.type(within(dialog).getByLabelText(/Quantity/), '250')
    await user.type(within(dialog).getByLabelText(/Unit/), 'g')
    await user.click(
      within(dialog).getByRole('button', { name: 'Add material' }),
    )

    await waitFor(() =>
      expect(rpcNamed(activeClient, 'create_model_record')?.args).toMatchObject(
        {
          p_project_id: PROJECT_ID,
          p_title: 'Sodium acetate',
          p_properties: expect.objectContaining({ quantity: 250, unit: 'g' }),
        },
      ),
    )
  })

  it('says why a material cannot be added without a name or quantity', async () => {
    fixtures.reagents = []
    const user = userEvent.setup()
    renderRoute()

    await screen.findByText('No lots in stock')
    await user.click(screen.getByRole('button', { name: 'Add material' }))
    const dialog = await screen.findByRole('dialog', { name: 'New material' })
    await user.click(
      within(dialog).getByRole('button', { name: 'Add material' }),
    )

    expect(rpcNamed(activeClient, 'create_model_record')).toBeUndefined()
    expect(within(dialog).getByText('Enter the material name.')).toBeTruthy()
    expect(
      within(dialog).getByText('Enter a quantity greater than zero.'),
    ).toBeTruthy()
  })
})

describe('?selected= across tabs', () => {
  it('switches to the tab that holds the linked lot', async () => {
    fixtures.reagents = [
      makeReagent(),
      makeReagent({
        id: 'mat-2',
        identifier: 'MAT-0002',
        status: 'quarantined',
      }),
    ]
    initialSearch = { selected: 'mat-2' }
    const router = renderRoute()

    await waitFor(() =>
      expect(router.state.location.search).toMatchObject({
        tab: 'quarantine',
        selected: 'mat-2',
      }),
    )
  })
})
