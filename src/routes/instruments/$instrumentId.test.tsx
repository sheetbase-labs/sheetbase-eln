/**
 * LAB-06.2/LAB-06.3 — the instrument record page is where a qualification is
 * seen, granted and revoked, because the booking path refuses an unqualified
 * booker. Granting and revoking are workspace-owner actions, and recording a
 * calibration needs the workspace writer the RPC requires.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import './$instrumentId'

/** One `instrument_feeds` row, as the live readings list reads it. */
interface FeedFixture {
  id: string
  instrument_id: string
  name: string
  unit: string | null
  low_limit: number | null
  high_limit: number | null
  limit_state: 'ok' | 'low' | 'high'
  last_value: number
  last_at: string
  reading_count: number
}

/** One value a link puts in the address bar. */
type LinkSearchValue = string | number | boolean | null | undefined

/** What the route registers with the router double. */
interface RouteConfig {
  component?: React.ComponentType
}

interface RegisteredRoute {
  component: React.ComponentType | undefined
}

const registered: RegisteredRoute = vi.hoisted(() => ({
  component: undefined,
}))

/** The component the route registered with the router double. */
function routeComponent(): React.ComponentType {
  const component = registered.component

  if (!component) throw new Error('the instrument route has no component')

  return component
}

const InstrumentPage = routeComponent()

const dataClient = vi.hoisted(() => ({
  list: vi.fn<(...args: unknown[]) => Promise<unknown[]>>(async () => []),
  rpc: vi.fn<(name: string) => Promise<object>>(async () => ({})),
}))

const role = vi.hoisted(() => ({ current: 'owner' }))

const qualifications = vi.hoisted(() => ({
  current: [
    {
      user_id: 'u-1',
      user_name: 'Priya Raman',
      valid_until: '2027-10-11T12:01:47.526Z',
      current: true,
      qualified_for: 'cell culture only',
    },
  ],
}))

const requests: { current: object[] } = vi.hoisted(() => ({ current: [] }))

const calibrations: { current: object[] } = vi.hoisted(() => ({ current: [] }))

interface IntakeState {
  method: string
  parsers: object[]
  lastImport: { status: string; createdAt: string } | null
}

const intake: IntakeState = vi.hoisted(() => ({
  method: 'none',
  parsers: [],
  lastImport: null,
}))

const search = vi.hoisted(() => ({ current: {} }))
const feeds: { current: object[] } = vi.hoisted(() => ({ current: [] }))

// jsdom reports no layout, so the grid's virtualiser would render no rows: give
// every element the viewport a browser would report for the list area.
for (const prop of ['offsetHeight', 'clientHeight'] as const) {
  Object.defineProperty(HTMLElement.prototype, prop, {
    configurable: true,
    get: () => 600,
  })
}

// oxlint-disable-next-line anti-slop/no-module-mocking -- The favourite toggle reads its own workspace queries; the page under test only needs the slot to render empty.
vi.mock('#/components/favourites/favourite-toggle', () => ({
  FavouriteToggle: () => null,
}))

// oxlint-disable-next-line anti-slop/no-module-mocking -- The page takes its params, search and route context from the router at render time, so it is rendered through a router double.
vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (config: RouteConfig) => {
    registered.component = config.component

    return {
      useParams: () => ({ instrumentId: 'inst-1' }),
      useSearch: () => search.current,
      useRouteContext: () => ({
        context: {
          workspace: { id: 'ws-1', role: role.current },
          user: { id: 'u-0', name: 'Gareth P.' },
        },
      }),
      fullPath: '/instruments/$instrumentId',
      options: config,
    }
  },
  Outlet: () => null,
  redirect: <T,>(options: T): T => options,
  useNavigate: () => vi.fn(),
  Link: ({
    to,
    search: linkSearch,
    children,
  }: {
    to?: unknown
    search?: Record<string, LinkSearchValue>
    children?: React.ReactNode
  }) => {
    // The href is what the page hands the browser, search included: a Book
    // action that dropped the instrument would render the same href as a link
    // that never carried it.
    const target = z.string().safeParse(to)
    const path = target.success ? target.data : '#'

    const query = new URLSearchParams(
      Object.entries(linkSearch ?? {})
        .filter(([, value]) => value != null)
        .map(([key, value]) => [key, String(value)]),
    ).toString()

    return <a href={query ? `${path}?${query}` : path}>{children}</a>
  },
}))

// oxlint-disable-next-line anti-slop/no-module-mocking -- notebook-data opens its client at module scope; the reads under test go through the recorded client below.
vi.mock('#/lib/notebook-data', async (importOriginal) => ({
  ...(await importOriginal()),
  notebookDataClient: dataClient,
}))

// oxlint-disable-next-line anti-slop/no-module-mocking -- Names are read through a provider the page mounts; this keeps the labels to the ids the assertions use.
vi.mock('#/lib/user-names', () => ({
  useUserNames: () => ({
    names: {},
    userLabel: (userId: string) => userId,
  }),
}))

// oxlint-disable-next-line anti-slop/no-module-mocking -- The instrument reads are the data under test; each hook is replaced with a fixed row so the page's own rendering and actions are what is exercised.
vi.mock(
  '#/components/instruments/instruments-data',
  async (importOriginal) => ({
    ...(await importOriginal()),
    useInstrument: () => ({
      data: {
        id: 'inst-1',
        displayId: 'INS-0042',
        name: 'Ambr 250',
        instrumentType: 'bioreactor',
        model: null,
        serialNumber: null,
        vendor: null,
        location: 'Lab 2',
        ownerId: null,
        retiredAt: null,
        intakeMethod: intake.method,
        position: 1,
        updatedAt: '2026-10-01T00:00:00Z',
      },
      isLoading: false,
      isSuccess: true,
    }),
    useInstrumentRuns: () => ({ data: [], isSuccess: true }),
    useInstrumentHistory: () => ({ data: [], isSuccess: true }),
    useInstrumentUsedBy: () => ({ data: [], isSuccess: true }),
    useInstrumentWeek: () => ({ data: [], isSuccess: true }),
    useInstrumentCalibrations: () => ({
      data: calibrations.current,
      isSuccess: true,
    }),
    useInstrumentParsers: () => ({ data: intake.parsers, isSuccess: true }),
    useInstrumentLastImport: () => ({
      data: intake.lastImport,
      isSuccess: true,
    }),
    useInstrumentNextBooking: () => ({
      data: { bookable: true, next: null },
      isSuccess: true,
    }),
  }),
)

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  return render(
    <QueryClientProvider client={client}>
      <InstrumentPage />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  role.current = 'owner'
  calibrations.current = []
  search.current = {}
  intake.method = 'none'
  intake.parsers = []
  intake.lastImport = null
  requests.current = []
  feeds.current = []
  dataClient.list.mockImplementation(async (...args: unknown[]) => {
    if (String(args[0]) === 'projects')
      return [{ id: 'p-1', title: 'Process development' }]

    if (String(args[0]) === 'instrument_qualification_requests')
      return requests.current

    if (String(args[0]) === 'instrument_feeds') return feeds.current

    if (
      String(args[0]) === 'qc_series' ||
      String(args[0]) === 'instrument_run_documents'
    )
      return []

    return [{ user_id: 'u-2' }]
  })
  dataClient.rpc.mockImplementation((name: string) => {
    if (name === 'instrument_qualification_list')
      return Promise.resolve(qualifications.current)

    if (name === 'list_instrument_feed_series') return Promise.resolve([])

    return Promise.resolve({})
  })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('live readings', () => {
  const feed = (overrides: Partial<FeedFixture> = {}): FeedFixture => ({
    id: 'feed-1',
    instrument_id: 'inst-1',
    name: 'Chamber temperature',
    unit: '°C',
    low_limit: 2,
    high_limit: 8,
    limit_state: 'ok',
    last_value: 4.25,
    last_at: new Date().toISOString(),
    reading_count: 120,
    ...overrides,
  })

  it('shows what the instrument is measuring and where it sits against its limits', async () => {
    feeds.current = [
      feed(),
      feed({
        id: 'feed-2',
        name: 'Door',
        unit: null,
        low_limit: null,
        high_limit: 1,
        limit_state: 'high',
        last_value: 3,
      }),
    ]
    renderPage()

    expect(
      await screen.findByRole('button', { name: 'Chamber temperature' }),
    ).toBeTruthy()
    expect(screen.getByText('2 to 8 °C')).toBeTruthy()
    expect(screen.getByText('Too high')).toBeTruthy()
    expect(screen.getByText('below 1')).toBeTruthy()
    await waitFor(() =>
      expect(dataClient.rpc).toHaveBeenCalledWith(
        'list_instrument_feed_series',
        expect.objectContaining({ p_feed_id: 'feed-1' }),
      ),
    )
  })

  it('offers set-up to people who manage integrations, and hides the section from others when nothing has come in', async () => {
    renderPage()
    expect(
      await screen.findByRole('button', { name: 'Set up live readings' }),
    ).toBeTruthy()
    cleanup()

    role.current = 'viewer'
    renderPage()
    await screen.findByText('Priya Raman')
    expect(screen.queryByText('Live readings')).toBeNull()
  })

  it('stops keeping a measurement only after the confirmation', async () => {
    const user = userEvent.setup()
    feeds.current = [feed()]
    renderPage()

    await user.click(
      await screen.findByRole('button', { name: 'Stop keeping this' }),
    )
    expect(dataClient.rpc).not.toHaveBeenCalledWith(
      'remove_instrument_feed',
      expect.anything(),
    )
    await user.click(
      await screen.findByRole('button', { name: 'Delete readings' }),
    )
    await waitFor(() =>
      expect(dataClient.rpc).toHaveBeenCalledWith('remove_instrument_feed', {
        p_feed_id: 'feed-1',
      }),
    )
  })
})

describe('instrument qualification', () => {
  it('shows who is qualified, until when, and the instrument scope', async () => {
    renderPage()

    expect(await screen.findByText('Priya Raman')).toBeTruthy()
    expect(screen.getByText('11 Oct 2027')).toBeTruthy()
    expect(screen.getByText('Current')).toBeTruthy()
    expect(screen.getByText('cell culture only')).toBeTruthy()
    expect(dataClient.rpc).toHaveBeenCalledWith(
      'instrument_qualification_list',
      {
        p_instrument_id: 'inst-1',
      },
    )
  })

  it('revokes a qualification only after the confirmation', async () => {
    const user = userEvent.setup()
    renderPage()

    // Revoke sits in the row's menu, not as a red button on every row.
    expect(screen.queryByRole('button', { name: 'Revoke' })).toBeNull()
    await user.click(await screen.findByRole('button', { name: 'Actions' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Revoke' }))
    expect(dataClient.rpc).not.toHaveBeenCalledWith(
      'revoke_instrument_qualification',
      expect.anything(),
    )

    await user.click(
      await screen.findByRole('button', { name: 'Revoke qualification' }),
    )
    await waitFor(() =>
      expect(dataClient.rpc).toHaveBeenCalledWith(
        'revoke_instrument_qualification',
        { p_instrument_id: 'inst-1', p_user_id: 'u-1' },
      ),
    )
  })

  it('grants a qualification with an expiry the server will accept', async () => {
    const user = userEvent.setup()
    renderPage()

    fireEvent.click(
      await screen.findByRole('button', { name: 'Grant qualification' }),
    )
    await user.click(screen.getByRole('button', { name: /^Person/ }))
    // The only member is the last row, after "Choose a workspace member".
    const rows = await screen.findAllByRole('option')

    await user.click(rows[rows.length - 1])
    fireEvent.change(screen.getByLabelText(/^Valid until/), {
      target: { value: '2027-01-31' },
    })
    fireEvent.change(screen.getByLabelText(/^Qualified for/), {
      target: { value: 'pH probes only' },
    })
    await user.click(
      screen.getByRole('button', { name: 'Grant qualification' }),
    )

    await waitFor(() =>
      expect(dataClient.rpc).toHaveBeenCalledWith(
        'set_instrument_qualification',
        expect.objectContaining({
          p_instrument_id: 'inst-1',
          p_user_id: 'u-2',
          p_valid_until: '2027-01-31T00:00:00.000Z',
          p_qualified_for: 'pH probes only',
        }),
      ),
    )
  })

  it('offers no calibration or qualification action to a read-only role', async () => {
    role.current = 'viewer'
    renderPage()

    await screen.findByText('Priya Raman')
    expect(
      screen.queryByRole('button', { name: 'Record calibration' }),
    ).toBeNull()
    expect(
      screen.queryByRole('button', { name: 'Grant qualification' }),
    ).toBeNull()
    expect(screen.queryByRole('button', { name: 'Revoke' })).toBeNull()
    expect(screen.getByText(/A workspace owner grants/)).toBeTruthy()
    expect(
      screen.queryByRole('button', { name: 'Request qualification' }),
    ).toBeNull()
  })
})

function pendingRequest(userId: string) {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    instrument_id: 'inst-1',
    user_id: userId,
    note: null,
    status: 'pending',
    created_at: '2026-10-01T00:00:00Z',
    updated_at: '2026-10-01T00:00:00Z',
  }
}

describe('asking to be qualified', () => {
  it('shows an owner who is waiting, and lets them dismiss the request', async () => {
    requests.current = [pendingRequest('u-2')]
    renderPage()

    expect(await screen.findByText('Waiting to be qualified')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    await waitFor(() =>
      expect(dataClient.rpc).toHaveBeenCalledWith(
        'dismiss_instrument_qualification_request',
        expect.objectContaining({
          p_request_id: '00000000-0000-4000-8000-000000000001',
        }),
      ),
    )
  })

  it('lets a member ask the owners, once', async () => {
    role.current = 'member'
    renderPage()

    fireEvent.click(
      await screen.findByRole('button', { name: 'Request qualification' }),
    )
    await waitFor(() =>
      expect(dataClient.rpc).toHaveBeenCalledWith(
        'request_instrument_qualification',
        { p_instrument_id: 'inst-1', p_note: null },
      ),
    )
  })

  it('shows a member who already asked a disabled button', async () => {
    role.current = 'member'
    requests.current = [pendingRequest('u-0')]
    renderPage()

    const button = await screen.findByRole<HTMLButtonElement>('button', {
      name: 'Qualification requested',
    })

    expect(button.disabled).toBe(true)
  })
})

describe('instrument record actions and dates', () => {
  it('offers Book and carries this instrument to the Schedule', async () => {
    renderPage()

    const book = await screen.findByRole('link', { name: 'Book' })
    expect(book.getAttribute('href')).toBe('/schedule?book=inst-1')
  })

  it('writes calibration days as dates, not raw ISO', async () => {
    calibrations.current = [
      {
        id: 'cal-1',
        instrumentId: 'inst-1',
        performedAt: '2026-09-11T00:00:00.000Z',
        dueAt: '2027-04-09T00:00:00.000Z',
        certificateFileId: null,
        performedByUserId: null,
        notes: null,
      },
    ]
    renderPage()

    // The due date is a header fact; the Calibration tab says both again in
    // its summary and its history table.
    await userEvent
      .setup()
      .click(await screen.findByRole('tab', { name: /^Calibration/ }))
    expect(await screen.findByText('Last performed')).toBeTruthy()
    expect(screen.getAllByText('11 Sep 2026').length).toBeGreaterThanOrEqual(2)
    expect(screen.getAllByText('9 Apr 2027').length).toBeGreaterThanOrEqual(2)
    expect(screen.queryByText('2026-09-11')).toBeNull()
  })
})

describe('J-INS-10 overdue calibration and its certificate', () => {
  const OVERDUE = {
    id: 'cal-1',
    instrumentId: 'inst-1',
    performedAt: '2025-01-01T00:00:00.000Z',
    dueAt: '2025-07-01T00:00:00.000Z',
    certificateFileId: null,
    performedByUserId: null,
    notes: null,
  }

  it('shows the overdue notice on the record page with the step that clears it', async () => {
    calibrations.current = [OVERDUE]
    renderPage()

    const line = await screen.findByText(/^Calibration overdue\./)
    // The page's one state line, with the step that clears it.
    expect(line.closest('[data-record-state="bad"]')).toBeTruthy()
    expect(
      screen.getAllByRole('button', { name: 'Record calibration' }).length,
    ).toBe(1)
  })

  it('names who can record it when the viewer cannot', async () => {
    role.current = 'viewer'
    calibrations.current = [OVERDUE]
    renderPage()

    await screen.findByText(/^Calibration overdue\./)
    expect(screen.getByText(/Ask someone with write access/)).toBeTruthy()
    expect(
      screen.queryByRole('button', { name: 'Record calibration' }),
    ).toBeNull()
  })

  it('opens the record dialog from the registry deep link', async () => {
    search.current = { record: '1' }
    renderPage()

    expect(await screen.findByText('Certificate project')).toBeTruthy()
    expect(
      await screen.findByLabelText('Calibration certificate', {
        selector: 'input',
      }),
    ).toBeTruthy()
  })

  it('uploads the certificate and passes its file id to the calibration', async () => {
    const user = userEvent.setup()

    const fetchMock = vi.fn(async (url: string) =>
      String(url).includes('upload-authorize')
        ? new Response(
            JSON.stringify({ fileRecordId: 'rec-1', fileObjectId: 'fo-9' }),
            { status: 201 },
          )
        : new Response('{}', { status: 200 }),
    )

    vi.stubGlobal('fetch', fetchMock)

    try {
      search.current = { record: '1' }
      renderPage()

      const input = await screen.findByLabelText('Calibration certificate', {
        selector: 'input',
      })

      await user.upload(
        input,
        new File(['%PDF'], 'cert.pdf', { type: 'application/pdf' }),
      )
      await screen.findByText('Certificate: cert.pdf')

      const buttons = screen.getAllByRole('button', {
        name: 'Record calibration',
      })

      await user.click(buttons[buttons.length - 1])

      await waitFor(() =>
        expect(dataClient.rpc).toHaveBeenCalledWith(
          'record_instrument_calibration',
          expect.objectContaining({ p_certificate_file_id: 'fo-9' }),
        ),
      )
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('J-INS-09 an automated instrument that is not delivering', () => {
  function automated(lastImport: { status: string; createdAt: string } | null) {
    intake.method = 'filedrop'
    intake.parsers = [{ id: 'p1', name: 'Plate export', validated: true }]
    intake.lastImport = lastImport
  }

  it('turns "Last import failed" into a retry through the import page for this instrument', async () => {
    automated({ status: 'failed', createdAt: new Date().toISOString() })
    renderPage()

    await screen.findByText('The last import failed.')
    expect(
      screen.getByRole('link', { name: 'Upload a file' }).getAttribute('href'),
    ).toBe('/import?instrument=inst-1')
  })

  it('tells a first-time instrument how data is supposed to arrive', async () => {
    automated(null)
    renderPage()

    expect(await screen.findByText('Waiting for first data.')).toBeTruthy()
    expect(screen.getByText(/once the first file is read/)).toBeTruthy()
  })

  it('names who can upload when the viewer cannot', async () => {
    role.current = 'viewer'
    automated(null)
    renderPage()

    await screen.findByText('Waiting for first data.')
    expect(screen.queryByRole('link', { name: 'Upload a file' })).toBeNull()
    expect(screen.getByText(/Ask someone with write access/)).toBeTruthy()
  })

  it('offers Upload on any instrument, with this instrument chosen', async () => {
    automated({ status: 'committed', createdAt: new Date().toISOString() })
    renderPage()

    await screen.findByText('Method')
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'More instrument actions' }))
    // The ⋯ menu's Upload item is a link to the import page.
    expect(
      (await screen.findByText('Upload')).closest('a')?.getAttribute('href'),
    ).toBe('/import?instrument=inst-1')
  })

  it('hides Upload from a viewer', async () => {
    role.current = 'viewer'
    automated({ status: 'committed', createdAt: new Date().toISOString() })
    renderPage()

    await screen.findByText('Method')
    // A viewer has nothing under ⋯, so there is no menu to open.
    expect(
      screen.queryByRole('button', { name: 'More instrument actions' }),
    ).toBeNull()
    expect(screen.queryByText('Upload')).toBeNull()
  })
})
