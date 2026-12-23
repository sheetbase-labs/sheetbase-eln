import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Toaster } from '#/components/ui/sonner'

const revision = {
  id: 'rev-0001',
  record_id: 'rec-0001',
  structure_version: 2,
  metadata_version: 1,
  metadata_snapshot: {
    title: 'Harvest timing study',
    identifier: 'EXP-0133',
  },
  block_snapshot: [
    {
      id: 'blk-1',
      type: 'text',
      payload: { text: 'Harvest timing: 48, 72 and 96 h' },
      payload_schema_version: 1,
      order: 1,
      version: 1,
    },
    {
      id: 'blk-2',
      type: 'measurement',
      payload: { text: 'H96 genome titre 7.3 × 10¹⁰' },
      payload_schema_version: 1,
      order: 2,
      version: 1,
    },
  ],
  integrity_algorithm: 'sha256',
  integrity_digest: 'c'.repeat(64),
  reason: 'Initial submission',
  superseded_by_revision_id: null,
  created_at: '2026-09-19T06:00:00.000Z',
  created_by_user_id: 'user-1',
}

const recordRow = {
  id: 'rec-0001',
  workspace_id: 'ws-0001',
  project_id: null,
  folder_id: null,
  kind: 'experiment',
  identifier: 'EXP-0133',
  title: 'Harvest timing study',
  status: 'signed',
  tags: [],
  structure_version: 2,
  metadata_version: 1,
  created_at: '2026-09-01T06:00:00.000Z',
  updated_at: '2026-09-19T06:00:00.000Z',
  archived_at: null,
  deleted_at: null,
  created_by_user_id: 'user-1',
  updated_by_user_id: null,
  properties: {},
  locked_at: '2026-09-19T06:00:00.000Z',
  locked_by_revision_id: 'rev-0001',
}

let answeredRecord: Omit<
  typeof recordRow,
  'locked_at' | 'locked_by_revision_id'
> & {
  locked_at: string | null
  locked_by_revision_id: string | null
} = recordRow

const drift = {
  revisionId: 'rev-0001',
  recordId: 'rec-0001',
  signedAt: '2026-09-19T06:00:00.000Z',
  record: {
    recordId: 'rec-0001',
    identifier: 'EXP-0133',
    signedTitle: 'Harvest timing study',
    currentTitle: 'Harvest timing study',
    renamed: false,
  },
  datasets: [],
  instruments: [],
  commentsAfterSigning: 0,
  drifted: false,
}

const read = (input: RequestInfo | URL): string =>
  new URL(
    input instanceof Request ? input.url : String(input),
    'http://localhost',
  ).pathname

const fetchSeam = vi.fn((input: RequestInfo | URL) => {
  switch (read(input)) {
    case '/api/db/revisions':
      return Response.json([revision])
    case '/api/db/revision_analysis_results':
    case '/api/db/revision_sheet_evidence':
      return Response.json([])
    case '/api/db/records':
      return Response.json([answeredRecord])
    case '/api/db/signatures':
      return Response.json([])
    case '/api/db/rpc/revision_drift':
      return Response.json(drift)
    case '/api/export/revision/rev-0001/package':
    case '/api/export/revision/rev-0001/pdf':
      return Response.json(null, { status: 404 })
    default:
      return Response.json([])
  }
})

vi.stubGlobal('fetch', fetchSeam)

const { EvidencePage } = await import('./-evidence-page')
const { dropSharedReads } = await import('#/lib/data-client')

const rootRoute = createRootRoute()

const blankRoute = (path: string) =>
  createRoute({
    getParentRoute: () => rootRoute,
    path,
    component: () => null,
  })

const router = createRouter({
  routeTree: rootRoute.addChildren([
    blankRoute('/inbox'),
    blankRoute('/records/$recordId/notebook'),
    createRoute({
      getParentRoute: () => rootRoute,
      path: '/evidence/$revisionId',
      component: EvidencePage,
    }),
  ]),
  history: createMemoryHistory({ initialEntries: ['/evidence/rev-0001'] }),
})

function element(node: Element | null): HTMLElement {
  if (!(node instanceof HTMLElement))
    throw new Error('expected an HTML element')

  return node
}

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  return render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
      <Toaster />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  answeredRecord = recordRow
})

afterEach(() => {
  cleanup()
  dropSharedReads()
  fetchSeam.mockClear()
})

describe('evidence page — phone rendering (MOB-02.4)', () => {
  it('replaces the desktop order/block/content table with one readable column', async () => {
    renderPage()
    await screen.findByRole('table', { name: 'Frozen revision content' })

    const table = screen.getByRole('table', {
      name: 'Frozen revision content',
    })

    expect(table.closest('[class*="max-md:hidden"]')).not.toBeNull()

    const phoneColumn = screen.getByRole('list', {
      name: 'Frozen revision content',
    })

    expect(phoneColumn.className).toContain('md:hidden')

    for (const item of within(phoneColumn).getAllByRole('listitem'))
      expect(item.className).toContain('min-h-14')
    within(phoneColumn).getByText('Harvest timing: 48, 72 and 96 h')
    within(phoneColumn).getByText('H96 genome titre 7.3 × 10¹⁰')
    within(phoneColumn).getByText('text')
    within(phoneColumn).getByText('measurement')
  })

  it('states the integrity facts in the phone column instead of only in the inspector', async () => {
    renderPage()
    await screen.findByRole('table', { name: 'Frozen revision content' })

    const phoneHash = await screen.findByText('Hash verified when signed')
    expect(phoneHash.closest('div')?.className).toContain('md:hidden')
    within(element(phoneHash.closest('div'))).getByText(
      `sha256 · ${'c'.repeat(64)}`,
    )

    const inspector = document.querySelector(
      'aside[aria-label="Evidence package"]',
    )

    expect(inspector).not.toBeNull()

    const inspectorHash = within(element(inspector)).getByText(
      'Verified when signed',
    )

    expect(inspectorHash.closest('div')?.className).toContain('max-md:hidden')
  })

  it('says the amendment needs a desktop rather than hiding the action', async () => {
    renderPage()
    await screen.findByRole('table', { name: 'Frozen revision content' })

    const amend = await screen.findByRole('button', {
      name: 'Create amendment',
    })

    expect(amend.className).toContain('max-md:hidden')
    expect(
      screen.getByText(/Creating an amendment needs a desktop/),
    ).toBeTruthy()

    expect(
      screen.getByRole('button', { name: 'Open live record' }),
    ).toBeTruthy()
  })
})

describe('evidence page — submitted but not signed', () => {
  it('does not call an unsigned revision signed', async () => {
    answeredRecord = {
      ...recordRow,
      status: 'in_review',
      locked_at: null,
      locked_by_revision_id: null,
    }
    renderPage()
    await screen.findByRole('table', { name: 'Frozen revision content' })

    expect(await screen.findByText('Submitted · not signed yet')).toBeTruthy()
    expect(screen.queryByText('Signed · frozen revision')).toBeNull()
    expect(screen.queryByText(/verified when signed/i)).toBeNull()
    expect(screen.getAllByText('Sealed when submitted').length).toBeGreaterThan(
      0,
    )

    expect(
      screen.queryByRole('button', { name: 'Create amendment' }),
    ).toBeNull()
  })

  it('says signed once the record is locked by this revision', async () => {
    renderPage()
    await screen.findByRole('table', { name: 'Frozen revision content' })
    expect(await screen.findByText('Signed · frozen revision')).toBeTruthy()
  })
})

describe('evidence page — package export (DATA-02)', () => {
  it('reports a refused package instead of replacing the page with the error body', async () => {
    renderPage()
    await screen.findByRole('table', { name: 'Frozen revision content' })

    fireEvent.click(screen.getByRole('button', { name: 'Export data (zip)' }))

    expect(
      (await screen.findAllByText('Couldn’t export the evidence')).length,
    ).toBeGreaterThan(0)
    expect(
      screen.getAllByText('This revision has nothing to export.').length,
    ).toBeGreaterThan(0)
    expect(fetchSeam).toHaveBeenCalledWith(
      '/api/export/revision/rev-0001/package',
    )

    expect(
      screen.getByRole('table', { name: 'Frozen revision content' }),
    ).toBeTruthy()
  })
})

describe('evidence page — PDF export', () => {
  it('fetches the internal PDF and reports a refusal beside the button', async () => {
    renderPage()
    await screen.findByRole('table', { name: 'Frozen revision content' })
    fireEvent.click(
      screen.getByRole('button', { name: 'Download record (PDF)' }),
    )
    await waitFor(() =>
      expect(fetchSeam).toHaveBeenCalledWith(
        '/api/export/revision/rev-0001/pdf',
      ),
    )

    expect(
      (await screen.findAllByText('Couldn’t export the evidence')).length,
    ).toBeGreaterThan(0)
  })
})

describe('evidence page — heading outline (frames a11y)', () => {
  it('descends one level at a time: the page H1, then the inspector sections at H2', async () => {
    renderPage()
    await screen.findByRole('table', { name: 'Frozen revision content' })

    const levels = screen
      .getAllByRole('heading')
      .map((heading) => Number(heading.tagName.slice(1)))

    expect(levels[0]).toBe(1)
    expect(levels.filter((level) => level === 1)).toHaveLength(1)
    levels.slice(1).forEach((level, index) => {
      expect(level - levels[index]).toBeLessThanOrEqual(1)
    })

    for (const name of ['Integrity', 'Revision', 'Amendments']) {
      expect(
        screen.getAllByRole('heading', { level: 2, name }).length,
      ).toBeGreaterThan(0)
    }
  })
})
