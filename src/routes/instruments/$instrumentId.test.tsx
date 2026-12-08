import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { InstrumentPage } from './$instrumentId'
import { RevokeQualificationDialog } from './-instrument-dialogs'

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

interface CalibrationFixture {
  id: string
  instrumentId: string
  performedAt: string
  dueAt: string
  certificateFileId: string | null
  performedByUserId: string | null
  notes: string | null
}

interface RequestFixture {
  id: string
  instrument_id: string
  user_id: string
  note: string | null
  status: string
  created_at: string
  updated_at: string
}

interface IntakeState {
  method: string
  parsers: { id: string; name: string; validated: boolean }[]
  lastImport: { status: string; createdAt: string } | null
}

interface Mutable<Value> {
  current: Value
}

interface InstrumentSearch {
  record?: '1'
}

const { state } = vi.hoisted(() => {
  const role = { current: 'owner' }

  const qualifications = {
    current: [
      {
        user_id: 'u-1',
        user_name: 'Priya Raman',
        valid_until: '2027-10-11T12:01:47.526Z',
        current: true,
        qualified_for: 'cell culture only',
      },
    ],
  }

  const requests: Mutable<RequestFixture[]> = { current: [] }

  const calibrations: Mutable<CalibrationFixture[]> = { current: [] }

  const intake: IntakeState = {
    method: 'none',
    parsers: [],
    lastImport: null,
  }

  const search: Mutable<{ record?: string }> = { current: {} }

  const feeds: Mutable<FeedFixture[]> = { current: [] }

  const rpcCalls: { name: string; args: unknown }[] = []

  const instrument = () => ({
    id: 'inst-1',
    display_id: 'INS-0042',
    name: 'Ambr 250',
    instrument_type: 'bioreactor',
    model: null,
    serial_number: null,
    vendor: null,
    location: 'Lab 2',
    owner_id: null,
    retired_at: null,
    out_of_service_at: null,
    out_of_service_reason: null,
    out_of_service_by: null,
    expected_back_on: null,
    qualified_for: null,
    created_at: null,
    created_by_user_id: null,
    intake_method: intake.method,
    position: 1,
    updated_at: '2026-10-01T00:00:00Z',
  })

  const fetchMock: typeof fetch = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = requestUrl(input)
      const path = url.pathname.replace(/^\/api\/db/, '')

      if (path.startsWith('/rpc/')) {
        const name = path.slice('/rpc/'.length)
        const args = requestBody(init)

        rpcCalls.push({ name, args })

        if (name === 'instrument_qualification_list')
          return Response.json(qualifications.current)

        if (name === 'list_instrument_feed_series') return Response.json([])

        if (name === 'record_results')
          return Response.json({ total: 0, rows: [] })

        if (name === 'record_timeline') return Response.json([])

        return Response.json({})
      }

      if (path.startsWith('/instruments')) {
        if (url.search.includes('select=id,retired_at'))
          return Response.json([{ id: 'inst-1', retired_at: null }])

        return Response.json([instrument()])
      }

      if (
        path.startsWith('/instrument_runs') ||
        path.startsWith('/instrument_run_documents') ||
        path.startsWith('/qc_series') ||
        path.startsWith('/calendar_bookings') ||
        path.startsWith('/change_events') ||
        path.startsWith('/connectors')
      )
        return Response.json([])

      if (path.startsWith('/instrument_calibrations'))
        return Response.json(
          calibrations.current.map((calibration) => ({
            id: calibration.id,
            instrument_id: 'inst-1',
            performed_at: calibration.performedAt,
            due_at: calibration.dueAt,
            certificate_file_id: calibration.certificateFileId,
            performed_by_user_id: calibration.performedByUserId,
            notes: calibration.notes,
          })),
        )

      if (path.startsWith('/parsers'))
        return Response.json(
          intake.parsers.map((parser) => ({
            id: parser.id,
            name: parser.name,
            instrument_id: 'inst-1',
          })),
        )

      if (path.startsWith('/parser_versions'))
        return Response.json(
          intake.parsers.map((parser, index) => ({
            id: `pv-${index}`,
            parser_id: parser.id,
            status: parser.validated ? 'validated' : 'draft',
          })),
        )

      if (path.startsWith('/dataset_imports'))
        return Response.json(
          intake.lastImport
            ? [
                {
                  instrument_id: 'inst-1',
                  status: intake.lastImport.status,
                  created_at: intake.lastImport.createdAt,
                },
              ]
            : [],
        )

      if (path.startsWith('/workspace_memberships'))
        return Response.json([{ user_id: 'u-2' }])

      if (path.startsWith('/projects'))
        return Response.json([{ id: 'p-1', title: 'Process development' }])

      if (path.startsWith('/instrument_qualification_requests'))
        return Response.json(requests.current)

      if (path.startsWith('/instrument_feeds'))
        return Response.json(feeds.current)

      return Response.json([])
    },
  )

  vi.stubGlobal('fetch', fetchMock)

  return {
    state: {
      role,
      qualifications,
      requests,
      calibrations,
      intake,
      search,
      feeds,
      rpcCalls,
    },
    fetchMock,
  }
})

for (const prop of ['offsetHeight', 'clientHeight'] as const) {
  Object.defineProperty(HTMLElement.prototype, prop, {
    configurable: true,
    get: () => 600,
  })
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

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  const auth = {
    user: { id: 'u-0', name: 'Gareth P.', email: 'gareth@example.com' },
    workspace: {
      id: 'ws-1',
      slug: 'lab',
      name: 'Lab',
      role: state.role.current,
    },
    workspaces: [],
    timeZone: 'UTC',
    collaborationEnabled: false,
  }

  const root = createRootRouteWithContext<{ auth: typeof auth }>()({
    component: () => <Outlet />,
  })

  const page = createRoute({
    getParentRoute: () => root,
    path: '/instruments/$instrumentId',
    validateSearch: (search: InstrumentSearch): InstrumentSearch => ({
      record: search.record === '1' ? '1' : undefined,
    }),
    beforeLoad: ({ context }) => ({ context: context.auth }),
    component: () => (
      <InstrumentPage
        resolveUserNames={async () => ({})}
        search={
          state.search.current.record === '1' ? { record: '1' } : undefined
        }
      />
    ),
  })

  const router = createRouter({
    routeTree: root.addChildren([page]),
    context: { auth },
    history: createMemoryHistory({
      initialEntries: [
        `/instruments/inst-1${state.search.current.record ? '?record=1' : ''}`,
      ],
    }),
  })

  return render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  state.role.current = 'owner'
  state.calibrations.current = []
  state.search.current = {}
  state.intake.method = 'none'
  state.intake.parsers = []
  state.intake.lastImport = null
  state.requests.current = []
  state.feeds.current = []
  state.rpcCalls.length = 0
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
    state.feeds.current = [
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
      expect(state.rpcCalls).toContainEqual({
        name: 'list_instrument_feed_series',
        args: expect.objectContaining({ p_feed_id: 'feed-1' }),
      }),
    )
  })

  it('offers set-up to people who manage integrations, and hides the section from others when nothing has come in', async () => {
    renderPage()
    expect(
      await screen.findByRole('button', { name: 'Set up live readings' }),
    ).toBeTruthy()
    cleanup()

    state.role.current = 'viewer'
    renderPage()
    await screen.findByText('Priya Raman')
    await waitFor(() => expect(screen.queryByText('Live readings')).toBeNull())
  })

  it('stops keeping a measurement only after the confirmation', async () => {
    const user = userEvent.setup()
    state.feeds.current = [feed()]
    renderPage()

    await user.click(
      await screen.findByRole('button', { name: 'Stop keeping this' }),
    )
    expect(state.rpcCalls).not.toContainEqual(
      expect.objectContaining({ name: 'remove_instrument_feed' }),
    )
    await user.click(
      await screen.findByRole('button', { name: 'Delete readings' }),
    )
    await waitFor(() =>
      expect(state.rpcCalls).toContainEqual({
        name: 'remove_instrument_feed',
        args: { p_feed_id: 'feed-1' },
      }),
    )
  })
})

async function pickDay(
  user: ReturnType<typeof userEvent.setup>,
  label: RegExp,
  months: number,
) {
  await user.click(screen.getByRole('button', { name: label }))

  for (let step = 0; step < Math.abs(months); step += 1) {
    await user.click(
      await screen.findByRole('button', {
        name: months > 0 ? /next month/i : /previous month/i,
      }),
    )
  }

  const grid = await screen.findByRole('grid')

  const days = within(grid)
    .getAllByRole('gridcell')
    .map((cell) => within(cell).queryByRole('button'))
    .filter(
      (day): day is HTMLButtonElement =>
        day instanceof HTMLButtonElement && !day.disabled,
    )

  await user.click(days[10])
}

describe('instrument qualification', () => {
  it('shows who is qualified, until when, and the instrument scope', async () => {
    renderPage()

    expect(await screen.findByText('Priya Raman')).toBeTruthy()
    expect(screen.getByText('11 Oct 2027')).toBeTruthy()
    expect(screen.getByText('Current')).toBeTruthy()
    expect(screen.getByText('cell culture only')).toBeTruthy()
    expect(state.rpcCalls).toContainEqual({
      name: 'instrument_qualification_list',
      args: { p_instrument_id: 'inst-1' },
    })
  })

  it('revokes a qualification only after the confirmation', async () => {
    const user = userEvent.setup()
    const onRevoke = vi.fn()

    render(
      <RevokeQualificationDialog
        target={{
          user_id: 'u-1',
          user_name: 'Priya Raman',
          valid_until: '2027-10-11T12:01:47.526Z',
          current: true,
          qualified_for: 'cell culture only',
        }}
        onOpenChange={() => {}}
        instrumentName="Ambr 250"
        personLabel={() => 'Priya Raman'}
        pending={false}
        onRevoke={onRevoke}
      />,
    )

    expect(onRevoke).not.toHaveBeenCalled()
    await user.click(
      screen.getByRole('button', { name: 'Revoke qualification' }),
    )
    expect(onRevoke).toHaveBeenCalledOnce()
  })

  it('grants a qualification with an expiry the server will accept', async () => {
    const user = userEvent.setup()
    renderPage()

    fireEvent.click(
      await screen.findByRole('button', { name: 'Grant qualification' }),
    )
    await user.click(screen.getByRole('button', { name: /^Person/ }))

    const rows = await screen.findAllByRole('option')

    await user.click(rows[rows.length - 1])
    await pickDay(user, /^Valid until/, 1)
    fireEvent.change(screen.getByLabelText(/^Qualified for/), {
      target: { value: 'pH probes only' },
    })
    await user.click(
      screen.getByRole('button', { name: 'Grant qualification' }),
    )

    await waitFor(() =>
      expect(state.rpcCalls).toContainEqual({
        name: 'set_instrument_qualification',
        args: expect.objectContaining({
          p_instrument_id: 'inst-1',
          p_user_id: 'u-2',
          p_valid_until: expect.stringMatching(/T00:00:00\.000Z$/),
          p_qualified_for: 'pH probes only',
        }),
      }),
    )
  })

  it('offers no calibration or qualification action to a read-only role', async () => {
    state.role.current = 'viewer'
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
    state.requests.current = [pendingRequest('u-2')]
    renderPage()

    expect(await screen.findByText('Waiting to be qualified')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    await waitFor(() =>
      expect(state.rpcCalls).toContainEqual({
        name: 'dismiss_instrument_qualification_request',
        args: expect.objectContaining({
          p_request_id: '00000000-0000-4000-8000-000000000001',
        }),
      }),
    )
  })

  it('lets a member ask the owners, once', async () => {
    state.role.current = 'member'
    renderPage()

    fireEvent.click(
      await screen.findByRole('button', { name: 'Request qualification' }),
    )
    await waitFor(() =>
      expect(state.rpcCalls).toContainEqual({
        name: 'request_instrument_qualification',
        args: { p_instrument_id: 'inst-1', p_note: null },
      }),
    )
  })

  it('shows a member who already asked a disabled button', async () => {
    state.role.current = 'member'
    state.requests.current = [pendingRequest('u-0')]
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

    const book = await screen.findByText('Book')
    expect(book.closest('a')?.getAttribute('href')).toBe(
      '/schedule?book=inst-1',
    )
  })

  it('writes calibration days as dates, not raw ISO', async () => {
    state.calibrations.current = [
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
    state.calibrations.current = [OVERDUE]
    renderPage()

    const line = await screen.findByText(/^Calibration overdue\./)

    expect(line.closest('[data-record-state="bad"]')).toBeTruthy()
    expect(
      screen.getAllByRole('button', { name: 'Record calibration' }).length,
    ).toBe(1)
  })

  it('offers no Book while the page says the instrument cannot be booked', async () => {
    state.calibrations.current = [OVERDUE]
    renderPage()

    await screen.findByText(/^Calibration overdue\./)
    expect(screen.queryByRole('button', { name: 'Book' })).toBeNull()
  })

  it('offers Book again once a valid calibration is recorded', async () => {
    state.calibrations.current = [
      { ...OVERDUE, dueAt: '2099-01-01T00:00:00.000Z' },
    ]
    renderPage()

    expect(await screen.findByRole('button', { name: 'Book' })).toBeTruthy()
  })

  it('names who can record it when the viewer cannot', async () => {
    state.role.current = 'viewer'
    state.calibrations.current = [OVERDUE]
    renderPage()

    await screen.findByText(/^Calibration overdue\./)
    expect(screen.getByText(/Ask someone with write access/)).toBeTruthy()
    expect(
      screen.queryByRole('button', { name: 'Record calibration' }),
    ).toBeNull()
  })

  it('opens the record dialog from the registry deep link', async () => {
    state.search.current = { record: '1' }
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

    const fetchMock = vi.fn(async (input: string | URL | Request) =>
      requestUrl(input).href.includes('upload-authorize')
        ? new Response(
            JSON.stringify({ fileRecordId: 'rec-1', fileObjectId: 'fo-9' }),
            { status: 201 },
          )
        : new Response('{}', { status: 200 }),
    )

    vi.stubGlobal('fetch', fetchMock)

    try {
      state.search.current = { record: '1' }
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
        expect(state.rpcCalls).toContainEqual({
          name: 'record_instrument_calibration',
          args: expect.objectContaining({ p_certificate_file_id: 'fo-9' }),
        }),
      )
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('J-INS-09 an automated instrument that is not delivering', () => {
  function automated(lastImport: { status: string; createdAt: string } | null) {
    state.intake.method = 'filedrop'
    state.intake.parsers = [{ id: 'p1', name: 'Plate export', validated: true }]
    state.intake.lastImport = lastImport
  }

  it('turns "Import failed" into a retry through the import page for this instrument', async () => {
    automated({ status: 'failed', createdAt: new Date().toISOString() })
    renderPage()

    await screen.findByText('The last import failed.')
    expect(
      (await screen.findByText('Upload a file'))
        .closest('a')
        ?.getAttribute('href'),
    ).toBe('/import?instrument=inst-1')
  })

  it('tells a first-time instrument how data is supposed to arrive', async () => {
    automated(null)
    renderPage()

    expect(await screen.findByText('Waiting for first data.')).toBeTruthy()
    expect(screen.getByText(/once the first file is read/)).toBeTruthy()
  })

  it('names who can upload when the viewer cannot', async () => {
    state.role.current = 'viewer'
    automated(null)
    renderPage()

    await screen.findByText('Waiting for first data.')
    await waitFor(() => expect(screen.queryByText('Upload a file')).toBeNull())
    expect(screen.getByText(/Ask someone with write access/)).toBeTruthy()
  })

  it('offers Upload on any instrument, with this instrument chosen', async () => {
    automated({ status: 'committed', createdAt: new Date().toISOString() })
    renderPage()

    await screen.findByText('Method')
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'More instrument actions' }))

    expect(
      (await screen.findByText('Upload')).closest('a')?.getAttribute('href'),
    ).toBe('/import?instrument=inst-1')
  })

  it('hides Upload from a viewer', async () => {
    state.role.current = 'viewer'
    automated({ status: 'committed', createdAt: new Date().toISOString() })
    renderPage()

    await screen.findByText('Method')

    expect(
      screen.queryByRole('button', { name: 'More instrument actions' }),
    ).toBeNull()
    expect(screen.queryByText('Upload')).toBeNull()
  })
})
