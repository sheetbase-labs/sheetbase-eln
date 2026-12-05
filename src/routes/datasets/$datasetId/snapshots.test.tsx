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
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Toaster } from '#/components/ui/sonner'
import { notebookDataClient } from '#/lib/notebook-data'
import { Route } from './snapshots'
import type { SnapshotVersion } from '#/components/datasets/snapshot-data'

const SnapshotsRoute = Route.options.component

if (!SnapshotsRoute) throw new Error('Snapshots route component required')

const list = vi.fn(async (resource: string, query = '') => {
  void query

  if (resource === 'datasets')
    return [{ id: 'ds-1', revision: 12, lifecycle: 'active' }]

  return []
})

const rpc = vi.fn(async (name: string) => {
  if (name === 'dataset_version_list') return versions

  if (name === 'snapshot_dataset')
    return { id: 'v-3', label: 'Gareth P. · saved by hand' }

  return null
})

vi.spyOn(notebookDataClient, 'list').mockImplementation(list)

vi.spyOn(notebookDataClient, 'rpc').mockImplementation(rpc)

const routeContext = {
  value: {
    workspace: { id: 'ws-1', name: 'Process Development', role: 'member' },
    user: { name: 'Gareth P.', email: 'gareth@example.com' },
  },
}

for (const prop of ['offsetHeight', 'clientHeight'] as const) {
  Object.defineProperty(HTMLElement.prototype, prop, {
    configurable: true,
    get: () => 600,
  })
}

let versions: SnapshotVersion[] = []

function version(overrides: Partial<SnapshotVersion>): SnapshotVersion {
  return {
    id: 'v-2',
    label: 'S-15',
    createdAt: '2026-09-25T10:11:00.000Z',
    createdByUserId: 'u-1',
    createdByCredentialId: null,
    createdByName: 'Gareth P.',
    sourceDatasetRevision: 12,
    rowCount: 96,
    contentHash: 'sha256:abc123',
    rowsRemovedAt: null,
    change: null,
    retention: {
      reason: 'cited_by_signed_record',
      keptUntil: '2041-09-25T00:00:00.000Z',
      policy: { citedYears: 15, uncitedYears: 2 },
    },
    source: {
      kind: 'manual',
      runId: null,
      definitionName: null,
      triggerKind: null,
      status: null,
      label: null,
      startedAt: null,
    },
    citedBy: {
      signedRevisions: [
        {
          revisionId: '11111111-1111-1111-1111-111111111111',
          signedAt: '2026-09-25T12:00:00.000Z',
          signerUserId: 'u-2',
        },
      ],
      pipelineRuns: [],
      analyses: [],
    },
    ...overrides,
  }
}

function renderRoute() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })

  const root = createRootRoute()

  const snapshots = createRoute({
    getParentRoute: () => root,
    path: '/datasets/$datasetId/snapshots',
    component: SnapshotsRoute,
  })

  const dataset = createRoute({
    getParentRoute: () => root,
    path: '/datasets/$datasetId',
    component: () => null,
  })

  const compare = createRoute({
    getParentRoute: () => root,
    path: '/datasets/$datasetId/compare',
    component: () => null,
  })

  const analysis = createRoute({
    getParentRoute: () => root,
    path: '/analysis/new',
    component: () => null,
  })

  const router = createRouter({
    routeTree: root.addChildren([snapshots, dataset, compare, analysis]),
    history: createMemoryHistory({
      initialEntries: ['/datasets/ds-1/snapshots'],
    }),
    context: { context: routeContext.value },
  })

  return render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
      <Toaster />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  routeContext.value = {
    workspace: { id: 'ws-1', name: 'Process Development', role: 'member' },
    user: { name: 'Gareth P.', email: 'gareth@example.com' },
  }
  versions = [
    version({ id: 'v-2', label: 'S-15' }),
    version({
      id: 'v-1',
      label: 'S-14',
      createdAt: '2026-09-24T16:04:00.000Z',
      sourceDatasetRevision: 11,
      rowCount: 88,
      retention: { reason: 'kept', keptUntil: '2038-01-01T00:00:00.000Z' },
      citedBy: { signedRevisions: [], pipelineRuns: [], analyses: [] },
    }),
  ]
  list.mockClear()
  rpc.mockClear()
  list.mockImplementation(async (resource: string, query = '') => {
    void query

    if (resource === 'datasets')
      return [{ id: 'ds-1', revision: 12, lifecycle: 'active' }]

    return []
  })

  rpc.mockImplementation(async (name: string) => {
    if (name === 'dataset_version_list') return versions

    if (name === 'snapshot_dataset')
      return { id: 'v-3', label: 'Gareth P. · saved by hand' }

    return null
  })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('dataset snapshots route', () => {
  it('creates a manual snapshot with the entered label and reports success', async () => {
    const user = userEvent.setup()
    renderRoute()

    await screen.findByText('S-15')
    await user.click(screen.getByRole('button', { name: 'Create snapshot' }))

    const dialog = await screen.findByRole('dialog')
    const label = within(dialog).getByRole('textbox')
    await user.clear(label)
    await user.type(label, 'Gareth P. · before cleaning')
    await user.click(
      within(dialog).getByRole('button', { name: 'Save snapshot' }),
    )

    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith(
        'snapshot_dataset',
        expect.objectContaining({
          p_dataset_id: 'ds-1',
          p_expected_dataset_revision: 12,
          p_label: 'Gareth P. · before cleaning',
        }),
      ),
    )
    expect(await screen.findByText(/Gareth P\. · saved by hand/)).toBeTruthy()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('surfaces an RPC refusal as a toast without crashing the tab', async () => {
    rpc.mockImplementation(async (name: string) => {
      if (name === 'dataset_version_list') return versions

      if (name === 'snapshot_dataset')
        throw { code: 'SB001', message: 'stale Dataset revision' }

      return null
    })

    const user = userEvent.setup()
    renderRoute()

    await screen.findByText('S-15')
    await user.click(screen.getByRole('button', { name: 'Create snapshot' }))
    await screen.findByRole('dialog')
    await user.click(screen.getByRole('button', { name: 'Save snapshot' }))

    expect(await screen.findByText('Couldn’t save the snapshot')).toBeTruthy()
    expect(
      screen.getByText(
        'This dataset changed elsewhere. Refresh and try again.',
      ),
    ).toBeTruthy()
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('disables snapshot creation for a non-writer', async () => {
    routeContext.value = {
      workspace: { id: 'ws-1', name: 'Process Development', role: 'viewer' },
      user: { name: 'Gareth P.', email: 'gareth@example.com' },
    }
    renderRoute()

    await screen.findByText('S-15')

    const button = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Create snapshot',
    })

    expect(button.disabled).toBe(true)
    expect(
      screen.getByText(/You have read access to this dataset/),
    ).toBeTruthy()
  })

  it('blames a failed revision read, not the archive state', async () => {
    list.mockRejectedValueOnce(new Error('offline'))
    renderRoute()

    await screen.findByText(/current revision couldn’t be read/)
    expect(
      screen.queryByText(/Archived datasets can’t be snapshotted/),
    ).toBeNull()
    expect(
      screen.getByRole<HTMLButtonElement>('button', {
        name: 'Create snapshot',
      }).disabled,
    ).toBe(true)
  })

  it('shows the selected snapshot read model and a compare link to both versions', async () => {
    renderRoute()

    await screen.findByText('S-15')

    expect(screen.getByText('sha256:abc123')).toBeTruthy()
    expect(screen.getByText(/Signed record 11111111/)).toBeTruthy()
    expect(screen.getByText('Saved by hand')).toBeTruthy()

    const compare = screen.getAllByRole('link', {
      name: 'Compare snapshots',
    })

    expect(compare.map((node) => node.getAttribute('href'))).toContain(
      '/datasets/ds-1/compare?from=v-2&to=v-1',
    )
  })

  it('opens the analysis studio on exactly the selected snapshot', async () => {
    renderRoute()

    await screen.findByText('S-15')

    const analyse = screen.getAllByRole('link', {
      name: 'Analyse this snapshot',
    })

    expect(analyse.map((node) => node.getAttribute('href'))).toContain(
      '/analysis/new?dataset=ds-1&snapshot=v-2&mode=analyse',
    )
  })

  it('warns before removal and keeps a prunable snapshot with a reason', async () => {
    const user = userEvent.setup()
    versions = [
      version({
        id: 'v-9',
        label: 'S-5',
        rowCount: 40,
        retention: {
          reason: 'uncited_after_archive',
          keptUntil: '2027-10-03T00:00:00.000Z',
          policy: { citedYears: 15, uncitedYears: 2 },
        },
        citedBy: { signedRevisions: [], pipelineRuns: [], analyses: [] },
      }),
    ]
    renderRoute()

    await screen.findByText('S-5')
    expect(
      screen.getByText('S-5 is due for row removal on 3 Oct 2027.'),
    ).toBeTruthy()

    await user.click(screen.getAllByRole('button', { name: 'Keep S-5' })[0])
    const dialog = await screen.findByRole('dialog')
    await user.type(
      within(dialog).getByRole('textbox'),
      'Still needed for the 2027 review',
    )
    await user.click(
      within(dialog).getByRole('button', { name: 'Keep snapshot' }),
    )

    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('keep_dataset_version', {
        p_version_id: 'v-9',
        p_reason: 'Still needed for the 2027 review',
      }),
    )
    expect(await screen.findByText('Snapshot S-5 kept')).toBeTruthy()
    expect(screen.getByText(/be removed by retention/)).toBeTruthy()
  })

  it('does not offer Keep to a non-writer but still shows the warning', async () => {
    routeContext.value = {
      workspace: { id: 'ws-1', name: 'Process Development', role: 'viewer' },
      user: { name: 'Gareth P.', email: 'gareth@example.com' },
    }
    versions = [
      version({
        id: 'v-9',
        label: 'S-5',
        rowCount: 40,
        retention: {
          reason: 'uncited_after_archive',
          keptUntil: '2027-10-03T00:00:00.000Z',
          policy: { citedYears: 15, uncitedYears: 2 },
        },
        citedBy: { signedRevisions: [], pipelineRuns: [], analyses: [] },
      }),
    ]
    renderRoute()

    await screen.findByText('S-5')
    expect(
      screen.getByText('S-5 is due for row removal on 3 Oct 2027.'),
    ).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Keep S-5' })).toBeNull()
  })

  it('reports a tombstoned snapshot clearly instead of an empty view', async () => {
    versions = [
      version({
        id: 'v-3',
        label: 'S-3',
        rowCount: 0,
        rowsRemovedAt: '2026-09-12T00:00:00.000Z',
        retention: {
          reason: 'uncited_after_archive',
          keptUntil: '2026-01-01T00:00:00.000Z',
          policy: { citedYears: 15, uncitedYears: 2 },
        },
        citedBy: { signedRevisions: [], pipelineRuns: [], analyses: [] },
      }),
    ]
    renderRoute()

    await screen.findByText('S-3')
    expect(screen.getAllByText('Rows removed').length).toBeGreaterThan(0)
    expect(
      screen.getByText(/Links and citations still open this page/),
    ).toBeTruthy()
    expect(screen.getByText(/nothing left to compare/)).toBeTruthy()

    expect(screen.queryByText(/due for row removal/)).toBeNull()
  })
})
