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
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { notebookDataClient } from '#/lib/notebook-data'
import { Route } from './scan'

const ScanRoute = Route.options.component

if (!ScanRoute) throw new Error('Scan route component required')

const sampleWire = {
  id: 's-1',
  workspace_id: 'ws',
  project_id: null,
  folder_id: null,
  kind: 'sample',
  identifier: 'SMP-2231',
  title: 'Harvest lot HL-0934',
  status: 'available',
  tags: [],
  structure_version: 1,
  metadata_version: 7,
  created_at: '2026-09-16T00:00:00.000Z',
  updated_at: '2026-09-16T11:20:00.000Z',
  archived_at: null,
  deleted_at: null,
  created_by_user_id: 'u-1',
  updated_by_user_id: null,
  properties: {},
  custom_fields: {},
  locked_at: null,
  locked_by_revision_id: null,
}

const otherSampleWire = {
  ...sampleWire,
  id: 's-2',
  identifier: 'SMP-0002',
  title: 'Harvest lot HL-0002',
}

const instrumentWire = {
  id: 'i-1',
  display_id: 'INS-0007',
  name: 'Plate reader',
  instrument_type: 'plate_reader',
  intake_method: 'manual',
}

const state = {
  records: [sampleWire, otherSampleWire],
  instruments: [instrumentWire],
}

let failCode: string | null = null

function search(query: string, value: string): boolean {
  const match = /[?&](identifier|display_id)=(eq|ilike)\.([^&]+)/.exec(query)

  if (!match) return false
  const decoded = decodeURIComponent(match[3]).replaceAll('*', '')

  if (match[2] === 'eq') return value === decoded

  return true
}

const list = vi.fn(async (resource: string, query = '') => {
  if (resource === 'records') {
    if (failCode && query.includes(encodeURIComponent(failCode)))
      throw new Error('The lookup service is unavailable.')

    const byId = /[?&]id=eq\.([^&]+)/.exec(query)

    if (byId) return state.records.filter((row) => row.id === byId[1])

    return state.records.filter((row) => search(query, row.identifier))
  }

  if (resource === 'instruments')
    return state.instruments.filter((row) => search(query, row.display_id))

  if (resource === 'record_models') return []

  return []
})

vi.spyOn(notebookDataClient, 'list').mockImplementation(list)

vi.spyOn(notebookDataClient, 'rpc').mockResolvedValue([])

afterEach(() => {
  cleanup()
  list.mockClear()
  vi.useRealTimers()
  HTMLMediaElement.prototype.play = originalPlay
  Reflect.deleteProperty(window, 'BarcodeDetector')
  Reflect.deleteProperty(navigator, 'mediaDevices')
  failCode = null
  state.records = [sampleWire, otherSampleWire]
  state.instruments = [instrumentWire]
})

const originalPlay = HTMLMediaElement.prototype.play.bind(
  HTMLMediaElement.prototype,
)

async function renderScan(path = '/scan') {
  const root = createRootRoute()

  const scan = createRoute({
    getParentRoute: () => root,
    path: '/scan',
    validateSearch: Route.options.validateSearch,
    component: ScanRoute,
  })

  const paths = ['/samples/$sampleId', '/schedule', '/readings/new'] as const

  const extras = paths.map((routePath) =>
    createRoute({
      getParentRoute: () => root,
      path: routePath,
      component: () => null,
    }),
  )

  const router = createRouter({
    routeTree: root.addChildren([scan, ...extras]),
    history: createMemoryHistory({ initialEntries: [path] }),
    context: { context: { user: { id: 'u-1' } } },
  })

  await router.load()

  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )

  return router
}

describe('Scan route', () => {
  it('resolves a typed identifier and shows the record', async () => {
    await renderScan()

    await userEvent.type(
      await screen.findByLabelText(/Type the ID/),
      'SMP-2231',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Find' }))

    await waitFor(() =>
      expect(
        within(
          screen.getByRole('region', { name: 'Scanned record' }),
        ).getByText('Harvest lot HL-0934'),
      ).toBeTruthy(),
    )
    expect(list).toHaveBeenCalledWith(
      'records',
      expect.stringContaining('identifier=eq.SMP-2231'),
    )
    expect(screen.getByText('Open sample')).toBeTruthy()
    expect(screen.getByText('Recent scans')).toBeTruthy()
  })

  it('offers suggestions when the identifier is unknown', async () => {
    await renderScan()

    await userEvent.type(
      await screen.findByLabelText(/Type the ID/),
      'SMP-9999',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Find' }))

    await waitFor(() =>
      expect(screen.getByText(/No record with ID SMP-9999/)).toBeTruthy(),
    )

    await userEvent.click(screen.getByRole('button', { name: 'SMP-0002' }))

    await waitFor(() =>
      expect(
        within(
          screen.getByRole('region', { name: 'Scanned record' }),
        ).getByText('Harvest lot HL-0002'),
      ).toBeTruthy(),
    )
  })

  it('resolves a code read from the camera', async () => {
    HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined)

    class Detector {
      async detect() {
        return [{ rawValue: 'SMP-2231' }]
      }
    }

    Object.defineProperty(window, 'BarcodeDetector', {
      configurable: true,
      writable: true,
      value: Detector,
    })
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async () => ({
          getTracks: () => [{ stop: vi.fn() }],
        })),
      },
    })
    await renderScan()
    vi.useFakeTimers()

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Start camera' }))
      await vi.advanceTimersByTimeAsync(300)
    })

    expect(
      within(screen.getByRole('region', { name: 'Scanned record' })).getByText(
        'Harvest lot HL-0934',
      ),
    ).toBeTruthy()
  })

  it('reports a lookup that fails instead of stopping with nothing on screen', async () => {
    failCode = 'SMP-2231'
    await renderScan()

    await userEvent.type(
      await screen.findByLabelText(/Type the ID/),
      'SMP-2231',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Find' }))

    await waitFor(() =>
      expect(
        screen.getByText('The lookup service is unavailable.'),
      ).toBeTruthy(),
    )
    expect(screen.queryByRole('region', { name: 'Scanned record' })).toBeNull()
  })
})

describe('Scan route actions', () => {
  it('offers Withdraw, Move and Record reading on a scanned sample, returning to this scan', async () => {
    await renderScan()
    await userEvent.type(
      await screen.findByLabelText(/Type the ID/),
      'SMP-2231',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Find' }))

    expect(await screen.findByRole('button', { name: 'Withdraw' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Move' })).toBeTruthy()
    const reading = screen.getByText('Record reading').closest('a')

    if (!reading) throw new Error('Record reading must be a link')

    expect(reading.getAttribute('href')).toContain('sample=s-1')
    expect(reading.getAttribute('href')).toContain(
      'returnTo=%2Fscan%3Fcode%3DSMP-2231',
    )
  })

  it('opens the code it was sent back with, already resolved', async () => {
    await renderScan('/scan?code=SMP-2231')
    await waitFor(() =>
      expect(list).toHaveBeenCalledWith(
        'records',
        expect.stringContaining('identifier=eq.SMP-2231'),
      ),
    )
    const region = await screen.findByRole('region', { name: 'Scanned record' })
    expect(within(region).getByText('Harvest lot HL-0934')).toBeTruthy()
  })

  it('offers booking on a scanned instrument, returning to this scan', async () => {
    await renderScan()
    await userEvent.type(
      await screen.findByLabelText(/Type the ID/),
      'INS-0007',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Find' }))
    expect(await screen.findByText('Book this instrument')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Withdraw' })).toBeNull()
  })
})
