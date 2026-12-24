import { z } from 'zod'
import { choose } from '../../../tests/unit/picker'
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
  cleanup,
  fireEvent,
  render as renderRaw,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Toaster } from '#/components/ui/sonner'
import { DataClientError } from '#/lib/data-client'
import type { DataClient } from '#/lib/data-client'
import type { RecordWire } from '#/lib/notebook-data'
import type { JsonObject } from '#/lib/workspace-admin'
import { samplePropertiesPayload } from '#/lib/samples'
import type {
  SampleEvent,
  SampleRecord,
  SampleReleaseCheckStatus,
} from '#/lib/samples'

import { SampleLayout } from './-sample-page'

const PROJECT_ID = '0e010000-0000-4000-8000-000000000401'
const WORKSPACE_ID = '0e010000-0000-4000-8000-000000000402'

let role = 'scientist'

interface State {
  sample: SampleRecord | null
  events: SampleEvent[]
  derived: Array<{
    linkId: string
    recordId: string
    parentRecordId: string
    identifier: string
    title: string
    status: string
    relation: string
    depth?: number
  }>
  balances: {
    sampleRecordId: string
    unit: string
    current: number
    used: number
    reserved: number
    free: number
  }
  releaseChecks: SampleReleaseCheckStatus
  measurements: unknown[]
  reservations: unknown[]
  failures: Partial<Record<string, Error>>
  rpcs: Array<{ name: string; args: JsonObject }>
}

const state: State = {
  sample: null,
  events: [],
  derived: [],
  balances: {
    sampleRecordId: 's-1',
    unit: 'mg',
    current: 12.5,
    used: 0,
    reserved: 0,
    free: 12.5,
  },
  releaseChecks: {
    passed: false,
    ruleCount: 1,
    failedCount: 1,
    checks: [
      {
        key: 'purity',
        label: 'Purity result',
        kind: 'measurement_required',
        passed: false,
        detail: 'measurement Purity is missing or outside the required range',
      },
    ],
  },
  measurements: [],
  reservations: [],
  failures: {},
  rpcs: [],
}

function sampleWire(row: SampleRecord): RecordWire {
  return {
    id: row.id,
    workspace_id: WORKSPACE_ID,
    project_id: row.projectId,
    folder_id: null,
    kind: 'sample',
    identifier: row.identifier,
    title: row.title,
    status: row.status,
    tags: row.tags,
    structure_version: row.structureVersion,
    metadata_version: row.metadataVersion,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    archived_at: row.archivedAt,
    deleted_at: row.deletedAt,
    created_by_user_id: row.createdByUserId,
    updated_by_user_id: row.updatedByUserId,
    properties: samplePropertiesPayload({
      sampleType: row.sampleType ?? undefined,
      quantity: row.quantity ?? undefined,
      quantityUnit: row.quantityUnit ?? undefined,
      storageLocation: row.storageLocation ?? undefined,
      barcode: row.barcode ?? undefined,
      lowStockThreshold: row.lowStockThreshold ?? undefined,
      notes: row.notes ?? undefined,
      holdCondition: row.holdCondition ?? undefined,
      holdStartedAt: row.holdStartedAt ?? undefined,
      holdDurationDays: row.holdDurationDays ?? undefined,
      holdUntil: row.holdUntil ?? undefined,
      allowedUseExperimentIds: row.allowedUseExperimentIds ?? undefined,
      quarantineReason: row.quarantineReason ?? undefined,
      quarantinedAt: row.quarantinedAt ?? undefined,
      disposalReason: row.disposalReason ?? undefined,
      disposedAt: row.disposedAt ?? undefined,
      releasedAt: row.releasedAt ?? undefined,
      releaseChecks: row.releaseChecks ?? undefined,
    }),
    custom_fields: {},
    locked_at: row.lockedAt,
    locked_by_revision_id: row.lockedByRevisionId,
  }
}

function eventWire(event: SampleEvent) {
  return {
    id: event.id,
    record_id: event.recordId,
    operation: event.operation,
    quantity_delta: event.quantityDelta,
    quantity_before: event.quantityBefore,
    quantity_after: event.quantityAfter,
    quantity_unit: event.quantityUnit,
    from_location: event.fromLocation,
    to_location: event.toLocation,
    actor_user_id: event.actorUserId,
    purpose_record_id: event.purposeRecordId,
    notes: event.notes,
    created_at: event.createdAt,
  }
}

function recordLinkWire(row: (typeof state)['derived'][number]) {
  return {
    id: row.linkId,
    source_record_id: row.parentRecordId,
    target_record_id: row.recordId,
    target_kind: 'sample',
    target_identifier: row.identifier,
    link_type: 'sample',
    link_metadata: { origin: row.relation },
    created_at: '2026-01-01T00:00:00.000Z',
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
  const sampleRow = () => sampleWire(state.sample ?? sample())

  const list = async <T,>(resource: string, query = ''): Promise<T[]> => {
    if (resource === 'records') {
      if (query.includes('kind=eq.sample'))
        return asRows<T>(state.sample ? [sampleRow()] : [])

      const ids = /id=in\.\(([^)]*)\)/.exec(query)?.[1]

      if (ids) {
        const wanted = new Set(ids.split(','))

        return asRows<T>([
          ...(state.sample && wanted.has(state.sample.id) ? [sampleRow()] : []),
          ...state.derived
            .filter((row) => wanted.has(row.recordId))
            .map((row) => ({
              ...sampleRow(),
              id: row.recordId,
              identifier: row.identifier,
              title: row.title,
              status: row.status,
            })),
        ])
      }

      if (query.includes('kind=eq.experiment'))
        return asRows<T>([
          {
            id: 'exp-1',
            identifier: 'EXP-0145',
            title: '50 L confirmation run',
          },
        ])

      if (query.includes('id=eq.smp-1'))
        return asRows<T>([
          { id: 'smp-1', identifier: 'SMP-0001', title: 'Lysate' },
        ])

      return asRows<T>(state.sample ? [sampleRow()] : [])
    }

    if (resource === 'sample_events')
      return asRows<T>(state.events.map(eventWire))

    if (resource === 'sample_reservations') return asRows<T>(state.reservations)

    if (resource === 'record_links')
      return asRows<T>(
        query.includes('target_record_id=eq.')
          ? []
          : state.derived.map(recordLinkWire),
      )

    if (resource === 'projects')
      return asRows<T>([{ id: PROJECT_ID, title: 'Malaria' }])

    return []
  }

  const rpc = async <T,>(name: string, args: JsonObject): Promise<T> => {
    state.rpcs.push({ name, args })

    const failure = state.failures[name]

    if (failure !== undefined) throw failure

    if (name === 'sample_quantity_balances')
      return asValue<T>(() => state.balances)

    if (name === 'sample_release_check_status')
      return asValue<T>(() => state.releaseChecks)

    if (name === 'sample_measurement_provenance')
      return asValue<T>(() => state.measurements)

    if (name === 'withdraw_sample')
      return asValue<T>(() => ({
        sample: sampleRow(),
        derivedSampleId: null,
        derivedSample: null,
      }))

    // The server writes the disposal and bumps the version, as
    // api.dispose_sample does, so the page keeps showing it after the save.
    if (name === 'dispose_sample' && state.sample) {
      state.sample = {
        ...state.sample,
        status: 'disposed',
        disposalReason: z.string().parse(args.p_reason),
        disposedAt: '2026-09-25T09:00:00.000Z',
        metadataVersion: state.sample.metadataVersion + 1,
      }

      return asValue<T>(() => sampleRow())
    }

    if (name === 'aliquot_sample') {
      const count = 'p_count' in args ? Number(args.p_count) : 2

      return asValue<T>(() => ({
        sample: sampleRow(),
        derivedSamples: [
          {
            ...sampleRow(),
            id: 't-1',
            identifier: 'SMP-9001',
            title: 'Tube 1',
          },
          {
            ...sampleRow(),
            id: 't-2',
            identifier: 'SMP-9002',
            title: 'Tube 2',
          },
        ].slice(0, count),
      }))
    }

    if (name === 'create_sample_reservation') {
      return asValue<T>(() => ({
        id: 'res-1',
        sampleRecordId: 's-1',
        experimentRecordId: 'exp-1',
        quantity: 2,
        unit: 'mg',
        planned: true,
        state: 'active',
        notes: null,
        createdByUserId: 'u-1',
        cancelledByUserId: null,
        cancelledAt: null,
        createdAt: '2026-09-16T00:00:00.000Z',
        updatedAt: '2026-09-16T00:00:00.000Z',
      }))
    }

    return asValue<T>(() => sampleRow())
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

function rpcNamed(name: string) {
  return state.rpcs.find((call) => call.name === name)
}

function rpcNames(): string[] {
  return state.rpcs.map((call) => call.name)
}

afterEach(cleanup)

function sample(overrides: Partial<SampleRecord> = {}): SampleRecord {
  return {
    id: 's-1',
    projectId: null,
    kind: 'sample',
    identifier: 'SMP-2220',
    title: 'pAAV9-RC, lot P-117',
    status: 'available',
    tags: [],
    structureVersion: 1,
    metadataVersion: 7,
    createdAt: '2026-09-16T00:00:00.000Z',
    updatedAt: '2026-09-16T11:20:00.000Z',
    archivedAt: null,
    deletedAt: null,
    createdByUserId: 'u-1',
    updatedByUserId: null,
    properties: {},
    customFields: {},
    lockedAt: null,
    lockedByRevisionId: null,
    sampleType: 'Plasmid',
    quantity: 12.5,
    quantityUnit: 'mg',
    storageLocation: 'F-3',
    barcode: null,
    lowStockThreshold: null,
    notes: null,
    holdCondition: null,
    holdStartedAt: null,
    holdDurationDays: null,
    holdUntil: null,
    allowedUseExperimentIds: null,
    quarantineReason: null,
    quarantinedAt: null,
    disposalReason: null,
    disposedAt: null,
    releasedAt: null,
    releaseChecks: null,
    ...overrides,
  }
}

function consumeEvent(): SampleEvent {
  return {
    id: 'e-1',
    recordId: 's-1',
    operation: 'consume',
    quantityDelta: -12.5,
    quantityBefore: 12.5,
    quantityAfter: 0,
    quantityUnit: 'mg',
    fromLocation: null,
    toLocation: null,
    actorUserId: 'u-9',
    purposeRecordId: null,
    notes: 'AEX resin screen',
    createdAt: '2026-09-11T10:40:00.000Z',
  }
}

async function renderRoute() {
  const root = createRootRoute({ component: () => <Outlet /> })

  const route = createRoute({
    getParentRoute: () => root,
    path: '/samples/$sampleId',
    component: () => (
      <SampleLayout
        client={fakeClient()}
        resolveUserNames={async () => ({ 'u-9': 'Gareth P.' })}
      />
    ),
    beforeLoad: () => ({
      context: {
        user: { id: 'u-1', name: 'Gareth' },
        workspace: { id: WORKSPACE_ID, role },
      },
    }),
  })

  const router = createRouter({
    routeTree: root.addChildren([route]),
    history: createMemoryHistory({ initialEntries: ['/samples/s-1'] }),
  })

  await router.load()

  return renderRaw(
    <QueryClientProvider
      client={
        new QueryClient({
          defaultOptions: {
            queries: { retry: false },
            mutations: { retry: false },
          },
        })
      }
    >
      <RouterProvider router={router} />
      <Toaster />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  role = 'scientist'
  state.sample = sample()
  state.events = []
  state.derived = []
  state.balances = {
    sampleRecordId: 's-1',
    unit: 'mg',
    current: 12.5,
    used: 0,
    reserved: 0,
    free: 12.5,
  }
  state.measurements = []
  state.reservations = []
  state.failures = {}
  state.rpcs = []
})

afterEach(() => {
  cleanup()
})

describe('sample detail state banner', () => {
  it('shows the quarantine reason and offers release to an authorised role', async () => {
    state.sample = sample({
      status: 'quarantined',
      quarantinedAt: '2026-09-16T11:20:00.000Z',
      quarantineReason: 'Endotoxin result pending from QC (EXP-0129)',
    })
    const user = userEvent.setup()
    await renderRoute()

    await screen.findByText('In quarantine since 16 Sep 2026.')
    expect(screen.getByText(/Endotoxin result pending from QC/)).toBeTruthy()

    expect(
      screen
        .getByRole('button', { name: 'View release basis' })
        .getAttribute('href'),
    ).toBe('/samples/s-1/measurements')

    await user.click(screen.getByRole('button', { name: 'Release…' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Confirm' }))

    await waitFor(() =>
      expect(rpcNamed('release_sample')?.args).toMatchObject({
        p_record_id: 's-1',
        p_expected_metadata_version: 7,
      }),
    )
    expect(await screen.findByText('Sample released')).toBeTruthy()
  })

  it('hides the release action from a role without the capability', async () => {
    role = 'viewer'
    state.sample = sample({
      status: 'quarantined',
      quarantineReason: 'Awaiting QC',
    })
    await renderRoute()

    await screen.findByText(/Awaiting QC/)
    expect(screen.queryByRole('button', { name: 'Release…' })).toBeNull()
  })

  it('records disposal for a past-hold sample and reports the RPC refusal', async () => {
    state.sample = sample({
      status: 'hold_exceeded',
      createdAt: '2026-09-17T14:10:00.000Z',
      holdCondition: '2–8 °C',
      holdDurationDays: 7,
    })
    const user = userEvent.setup()
    await renderRoute()

    await screen.findByText(
      'Hold limit passed on 24 Sep 2026 (7 days at 2–8 °C).',
    )
    await user.click(screen.getByRole('button', { name: 'Record disposal' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByRole('textbox'), 'Hold limit passed')
    await user.click(within(dialog).getByRole('button', { name: 'Confirm' }))

    await waitFor(() =>
      expect(rpcNamed('dispose_sample')?.args).toMatchObject({
        p_record_id: 's-1',
        p_reason: 'Hold limit passed',
      }),
    )
    // The page shows the disposal straight away, without a "done" toast.
    expect(await screen.findByText(/^Disposed on /)).toBeTruthy()
    expect(screen.queryByText('Sample disposed')).toBeNull()
  })

  it('surfaces a refused release as an error toast', async () => {
    state.sample = sample({
      status: 'quarantined',
      quarantineReason: 'Awaiting QC',
    })
    state.failures.release_sample = new Error('release checks failed')
    const user = userEvent.setup()
    await renderRoute()

    await screen.findByText(/Awaiting QC/)
    await user.click(screen.getByRole('button', { name: 'Release…' }))
    await screen.findByRole('dialog')
    await user.click(screen.getByRole('button', { name: 'Confirm' }))

    expect(
      await screen.findByText(
        'Couldn’t complete the sample operation. Try again.',
      ),
    ).toBeTruthy()
  })

  it('names the failed release checks in the dialog and links to measurements', async () => {
    state.sample = sample({
      status: 'quarantined',
      quarantineReason: 'Awaiting QC',
    })
    state.failures.release_sample = new DataClientError(
      'SB093',
      'release checks failed: ["Purity above 95%", "Endotoxin below 5 EU/mL"]',
      400,
    )
    const user = userEvent.setup()
    await renderRoute()

    await screen.findByText(/Awaiting QC/)
    await user.click(screen.getByRole('button', { name: 'Release…' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Confirm' }))

    const alert = await within(dialog).findByRole('alert')
    expect(within(alert).getByText('Purity above 95%')).toBeTruthy()
    expect(within(alert).getByText('Endotoxin below 5 EU/mL')).toBeTruthy()
    expect(
      within(alert)
        .getByRole('link', { name: 'Open measurements' })
        .getAttribute('href'),
    ).toBe('/samples/s-1/measurements')
    expect(screen.queryByText(/Could not/)).toBeNull()
  })

  it('states the consumed date and actor from the event stream', async () => {
    state.sample = sample({ status: 'consumed', quantity: 0 })
    state.events = [consumeEvent()]
    await renderRoute()

    await screen.findByText('Fully used on 11 Sep 2026 by Gareth P.')
    expect(screen.getByText(/AEX resin screen/)).toBeTruthy()
  })
})

describe('sample withdraw dialog', () => {
  it('shows the available amount and refuses an over-withdrawal inline', async () => {
    const user = userEvent.setup()
    await renderRoute()

    await screen.findByText('pAAV9-RC, lot P-117')
    await user.click(screen.getByRole('button', { name: 'Withdraw volume…' }))
    const dialog = await screen.findByRole('dialog')

    expect(within(dialog).getByText(/12.5 mg available/)).toBeTruthy()
    await user.type(
      within(dialog).getByRole('textbox', { name: /Volume/ }),
      '20',
    )
    expect(
      within(dialog).getByText('Only 12.5 mg left. Enter 12.5 or less.'),
    ).toBeTruthy()
    expect(
      within(dialog)
        .getByRole('button', { name: 'Withdraw' })
        .hasAttribute('disabled') ||
        within(dialog)
          .getByRole('button', { name: 'Withdraw' })
          .getAttribute('aria-disabled') === 'true',
    ).toBe(true)
    expect(rpcNamed('withdraw_sample')).toBeUndefined()
  })

  it('withdraws through api.withdraw_sample with the purpose and container', async () => {
    const user = userEvent.setup()
    await renderRoute()

    await screen.findByText('pAAV9-RC, lot P-117')
    await user.click(screen.getByRole('button', { name: 'Withdraw volume…' }))
    const dialog = await screen.findByRole('dialog')

    await user.type(
      within(dialog).getByRole('textbox', { name: /Volume/ }),
      '3',
    )
    await choose(user, /Purpose/, /EXP-0145/)
    await user.selectOptions(
      within(dialog).getByRole('combobox', { name: /Into/ }),
      'new',
    )
    await user.type(
      within(dialog).getByRole('textbox', { name: /New container label/ }),
      'Aliquot A',
    )
    await user.click(within(dialog).getByRole('button', { name: 'Withdraw' }))

    await waitFor(() =>
      expect(rpcNamed('withdraw_sample')?.args).toMatchObject({
        p_record_id: 's-1',
        p_quantity: 3,
        p_unit: 'mg',
        p_purpose_experiment_id: 'exp-1',
        p_expected_metadata_version: 7,
      }),
    )
    expect(await screen.findByText('Volume withdrawn')).toBeTruthy()
  })

  it('surfaces an over-withdrawal refused by the server as a clear error toast', async () => {
    state.balances = {
      sampleRecordId: 's-1',
      unit: 'mg',
      current: 12.5,
      used: 0,
      reserved: 10,
      free: 12.5,
    }
    state.failures.withdraw_sample = new DataClientError(
      'SB006',
      'insufficient free quantity: available 2, reserved 10, withdrawing 5',
      400,
    )
    const user = userEvent.setup()
    await renderRoute()

    await screen.findByText('pAAV9-RC, lot P-117')
    await user.click(screen.getByRole('button', { name: 'Withdraw volume…' }))
    const dialog = await screen.findByRole('dialog')

    await user.type(
      within(dialog).getByRole('textbox', { name: /Volume/ }),
      '5',
    )
    await choose(user, /Purpose/, /EXP-0145/)
    await user.click(within(dialog).getByRole('button', { name: 'Withdraw' }))

    expect(
      await screen.findByText('Only 2 mg available. Enter 2 or less.'),
    ).toBeTruthy()
  })
})

describe('the sample page main action', () => {
  it('offers Place in storage, not Withdraw, for a sample with no volume and no place', async () => {
    state.sample = sample({
      quantity: null,
      quantityUnit: null,
      storageLocation: null,
    })
    await renderRoute()

    await screen.findByText('pAAV9-RC, lot P-117')
    expect(
      screen.getByRole('button', { name: 'Place in storage…' }),
    ).toBeTruthy()
    expect(
      screen.queryByRole('button', { name: 'Withdraw volume…' }),
    ).toBeNull()
  })

  it('offers Receive stock once it is placed but still has no volume', async () => {
    state.sample = sample({
      quantity: null,
      quantityUnit: null,
      storageLocation: 'Freezer F-02 · Shelf 3',
    })
    await renderRoute()

    await screen.findByText('pAAV9-RC, lot P-117')
    expect(screen.getByRole('button', { name: 'Receive stock…' })).toBeTruthy()
    expect(
      screen.queryByRole('button', { name: 'Place in storage…' }),
    ).toBeNull()
  })

  it('keeps Withdraw volume as the main action for a sample with stock', async () => {
    await renderRoute()

    await screen.findByText('pAAV9-RC, lot P-117')
    expect(
      screen.getByRole('button', { name: 'Withdraw volume…' }),
    ).toBeTruthy()
    expect(
      screen.queryByRole('button', { name: 'Place in storage…' }),
    ).toBeNull()
  })
})

describe('sample aliquot and reading actions', () => {
  it('splits the sample into tubes through one call and lists them', async () => {
    const user = userEvent.setup()
    await renderRoute()

    await screen.findByText('pAAV9-RC, lot P-117')
    await user.click(
      screen.getByRole('button', { name: 'More sample actions' }),
    )
    await user.click(await screen.findByRole('menuitem', { name: 'Aliquot…' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(
      within(dialog).getByRole('textbox', { name: /Number of tubes/ }),
      '2',
    )
    await user.type(
      within(dialog).getByRole('textbox', { name: /Amount in each/ }),
      '5',
    )
    await choose(user, /For experiment/, /EXP-0145/)
    await user.click(
      within(dialog).getByRole('button', { name: 'Make 2 tubes' }),
    )

    await waitFor(() =>
      expect(rpcNamed('aliquot_sample')?.args).toMatchObject({
        p_record_id: 's-1',
        p_count: 2,
        p_quantity_each: 5,
        p_purpose_experiment_id: 'exp-1',
        p_expected_metadata_version: 7,
      }),
    )
    expect(
      await within(dialog).findByText('Made 2 tubes from SMP-2220'),
    ).toBeTruthy()
  })

  it('offers Record reading, which returns to this sample', async () => {
    const user = userEvent.setup()
    await renderRoute()
    await screen.findByText('pAAV9-RC, lot P-117')

    await user.click(
      screen.getByRole('button', { name: 'More sample actions' }),
    )
    const link = (await screen.findByText('Record reading')).closest('a')
    expect(link?.getAttribute('href')).toContain('/readings/new')
  })

  it('shows the live release checks on a quarantined sample, and not otherwise', async () => {
    state.sample = sample({
      status: 'quarantined',
      quarantineReason: 'Awaiting purity',
      quarantinedAt: '2026-09-15T09:00:00.000Z',
    })
    const first = await renderRoute()
    expect(await screen.findByText('Purity result')).toBeTruthy()
    expect(screen.getByText('0 of 1 checks pass')).toBeTruthy()
    first.unmount()

    state.sample = sample()
    await renderRoute()
    await screen.findByText('pAAV9-RC, lot P-117')
    expect(screen.queryByText('Purity result')).toBeNull()
    expect(
      rpcNames().filter((name) => name === 'sample_release_check_status'),
    ).toHaveLength(1)
  })

  it('does not offer to aliquot a sample that cannot be withdrawn', async () => {
    state.sample = sample({ status: 'quarantined' })
    await renderRoute()
    await screen.findByText('pAAV9-RC, lot P-117')
    expect(screen.queryByRole('button', { name: 'Aliquot…' })).toBeNull()
  })
})

describe('sample lineage export', () => {
  it('writes a CSV of the lineage it shows instead of promising a link', async () => {
    const createObjectURL = vi.fn<(blob: Blob) => string>(() => 'blob:lineage')
    const revokeObjectURL = vi.fn()
    const originalCreate = URL.createObjectURL.bind(URL)
    const originalRevoke = URL.revokeObjectURL.bind(URL)
    URL.createObjectURL = createObjectURL
    URL.revokeObjectURL = revokeObjectURL
    state.sample = sample({ status: 'disposed' })
    state.derived = [
      {
        linkId: 'l-1',
        recordId: 's-2',
        parentRecordId: 's-1',
        identifier: 'SMP-2221',
        title: 'Aliquot A',
        status: 'available',
        relation: 'Derived by withdrawal',
        depth: 0,
      },
    ]

    try {
      await renderRoute()

      const button = await screen.findByRole('button', {
        name: 'Export lineage',
      })

      vi.useFakeTimers()
      button.click()

      const blob = createObjectURL.mock.calls[0][0]
      expect(blob.type).toBe('text/csv')
      const csv = await blob.text()
      expect(csv).toContain('SMP-2221')

      expect(revokeObjectURL).not.toHaveBeenCalled()
      vi.advanceTimersByTime(60_000)
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:lineage')
    } finally {
      vi.useRealTimers()
      URL.createObjectURL = originalCreate
      URL.revokeObjectURL = originalRevoke
    }
  })
})

describe('sample hold, edit, receive and archive controls', () => {
  it('extends a passed hold and keeps the allowed experiments', async () => {
    state.sample = sample({
      status: 'hold_exceeded',
      holdDurationDays: 7,
      holdCondition: '2–8 °C',
      allowedUseExperimentIds: ['exp-1'],
    })
    const user = userEvent.setup()
    await renderRoute()

    await user.click(
      await screen.findByRole('button', { name: 'Extend hold…' }),
    )
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(/Hold until/), {
      target: { value: '2026-12-01' },
    })
    await user.type(
      within(dialog).getByLabelText(/Reason for the change/),
      'Retested stable',
    )
    await user.click(within(dialog).getByRole('button', { name: 'Save hold' }))

    await waitFor(() =>
      expect(rpcNamed('edit_sample')?.args).toMatchObject({
        p_record_id: 's-1',
        p_expected_metadata_version: 7,
        p_notes: 'Retested stable',
      }),
    )
  })

  it('offers re-qualification for a past-hold sample to a releasing role', async () => {
    state.sample = sample({ status: 'hold_exceeded' })
    await renderRoute()
    expect(
      await screen.findByRole('button', { name: 'Re-qualify…' }),
    ).toBeTruthy()
  })

  it('receives stock with the sample unit', async () => {
    const user = userEvent.setup()
    await renderRoute()

    await user.click(
      await screen.findByRole('button', { name: 'More sample actions' }),
    )
    await user.click(
      await screen.findByRole('menuitem', { name: 'Receive stock…' }),
    )
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText(/Quantity received/), '5')
    await user.click(within(dialog).getByRole('button', { name: 'Receive' }))

    await waitFor(() =>
      expect(rpcNamed('receive_sample')?.args).toMatchObject({
        p_record_id: 's-1',
        p_quantity: 5,
        p_unit: 'mg',
      }),
    )
  })

  it('archives a sample, and an archived sample offers restore', async () => {
    const user = userEvent.setup()
    await renderRoute()

    await user.click(
      await screen.findByRole('button', { name: 'More sample actions' }),
    )
    await user.click(await screen.findByRole('menuitem', { name: 'Archive…' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(rpcNames()).toContain('archive_sample'))

    cleanup()
    state.sample = sample({ archivedAt: '2026-09-20T00:00:00.000Z' })
    await renderRoute()
    await user.click(
      await screen.findByRole('button', { name: 'Restore sample…' }),
    )
    const restoreDialog = await screen.findByRole('dialog')
    await user.click(
      within(restoreDialog).getByRole('button', { name: 'Confirm' }),
    )
    await waitFor(() =>
      expect(rpcNamed('restore_sample')?.args).toMatchObject({
        p_record_id: 's-1',
        p_expected_metadata_version: 7,
      }),
    )
  })

  it('does not offer edit controls to a read-only role', async () => {
    role = 'viewer'
    await renderRoute()
    await screen.findByText('pAAV9-RC, lot P-117')
    expect(screen.queryByRole('button', { name: 'Edit hold…' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Archive…' })).toBeNull()
  })
})
