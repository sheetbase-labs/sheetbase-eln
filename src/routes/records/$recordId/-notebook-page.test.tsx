import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRootRouteWithContext,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import type { SheetbaseGridProps } from '#/components/sheet/sheetbase-grid'
import { SheetGridRendererContext } from '#/components/sheet/sheet-grid-renderer-context'
import type { DataClient } from '#/lib/data-client'
import type { FieldDefinition } from '#/lib/field-definition'
import * as commentsData from '#/lib/comments-data'
import type { NotebookBlock, NotebookRecord } from '#/lib/notebook-data'
import * as notebookExperience from '#/lib/notebook-experience'
import type { SheetInstance } from '#/lib/sheet-instance-data'
import { parseSheetInstanceState } from '#/lib/sheet-instance'

import {
  NotebookCanvas,
  NotebookInspector,
  StickyRecordHeader,
  useNotebookCellFacts,
} from './-notebook-page'

const gridRender = vi.fn()

interface TestSearch {
  reopen?: string
  returnTo?: string
  revision?: string
  tab?: string
}

function RecordingGrid(props: SheetbaseGridProps) {
  gridRender(props)

  return (
    <div
      data-testid="sheet-grid"
      data-columns={props.columns.map((column) => column.id).join(',')}
    />
  )
}

beforeAll(() => {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = new URL(
      input instanceof Request ? input.url : String(input),
      'http://localhost',
    )

    if (url.pathname.endsWith('read_sheet_instance_calculation_results'))
      return Response.json({ results: [] })

    return Response.json([])
  })
})

afterAll(() => {
  vi.unstubAllGlobals()
})

const emptyRectList: DOMRectList = Object.assign([], { item: () => null })

beforeAll(() => {
  document.elementFromPoint = () => null
  Range.prototype.getClientRects = () => emptyRectList
  Range.prototype.getBoundingClientRect = () => new DOMRect()
})

afterEach(() => {
  cleanup()
  gridRender.mockClear()
})

const FIELD_TURBIDITY = '10000000-0000-4000-8000-00000000000a'
const FIELD_LOAD = '10000000-0000-4000-8000-00000000000b'
const ROW_1 = '10000000-0000-4000-8000-000000000001'
const ROW_2 = '10000000-0000-4000-8000-000000000002'
const INSTANCE = '20000000-0000-4000-8000-000000000001'
const WORKSPACE = '20000000-0000-4000-8000-000000000002'

function decimalField(
  fieldId: string,
  key: string,
  label: string,
  unit: string,
  validation: { min: number; max: number },
): FieldDefinition {
  return {
    fieldId,
    key,
    label,
    description: null,
    logicalType: 'decimal',
    nullable: false,
    defaultValue: null,
    cardinality: 'one',
    quantity: {
      kind: 'amount',
      dimension: 'mass-per-volume',
      storageUnit: unit,
      preferredDisplayUnit: unit,
    },
    validation,
    category: null,
    relationship: null,
    computation: { mode: 'stored' },
    lifecycle: 'active',
  }
}

function sheetInstance(): SheetInstance {
  return {
    id: INSTANCE,
    workspaceId: WORKSPACE,
    projectId: null,
    notebookRecordId: 'r1',
    sourceDefinitionVersionId: null,
    name: 'Clarification runs',
    description: null,
    lifecycle: 'active',
    revision: 1,
    state: parseSheetInstanceState({
      bindings: [],
      localFields: [
        decimalField(FIELD_TURBIDITY, 'turbidity_out', 'Turbidity out', 'NTU', {
          min: 0,
          max: 50,
        }),
        decimalField(FIELD_LOAD, 'load', 'Load', 'mg/L', { min: 1, max: 30 }),
      ],
      localValues: {
        [ROW_1]: { [FIELD_TURBIDITY]: 61.5, [FIELD_LOAD]: 15 },
        [ROW_2]: { [FIELD_TURBIDITY]: 12, [FIELD_LOAD]: 45 },
      },
      calculationOverrides: {},
      presentation: {
        columnOrder: [],
        hiddenColumnIds: [],
        columnWidths: {},
        frozenColumnCount: 0,
        density: 'standard',
        filters: [],
        sorts: [],
      },
      provenance: { createdFrom: 'ad_hoc' },
    }),
    duplicatedFromInstanceId: null,
    createdAt: '2026-08-16T12:00:00.000Z',
    updatedAt: '2026-08-16T12:00:00.000Z',
    createdByUserId: 'u1',
    updatedByUserId: null,
  }
}

const record: NotebookRecord = {
  id: 'r1',
  projectId: null,
  kind: 'experiment',
  identifier: 'EXP-2025-0001',
  title: 'Virus Stability at 4C',
  status: 'in-progress',
  tags: ['stability'],
  structureVersion: 1,
  metadataVersion: 1,
  createdAt: '2026-07-18T12:00:00.000Z',
  updatedAt: '2026-07-18T13:00:00.000Z',
  archivedAt: null,
  deletedAt: null,
  createdByUserId: 'u1',
  updatedByUserId: null,
  properties: {},
  lockedAt: null,
  lockedByRevisionId: null,
}

const sheetBlock: NotebookBlock = {
  id: 'b1',
  recordId: record.id,
  type: 'sheet',
  payload: { instanceId: INSTANCE },
  payloadSchemaVersion: 1,
  order: 1,
  version: 1,
}

const fakeClient: DataClient = {
  list: async <T,>(): Promise<T[]> => [],
  count: async () => 0,
  rpc: async <T,>(): Promise<T> => {
    // SAFETY: this double answers no calls the assertions read; the page's own reads are driven by the query client.
    return {} as T
  },
  insert: async <T,>(): Promise<T> => {
    // SAFETY: this double answers no calls the assertions read; the page's own writes are driven by the query client.
    return {} as T
  },
  patch: async <T,>(): Promise<T[]> => [],
  remove: async () => [],
}

function NotebookSurfaces({ queryClient }: { queryClient: QueryClient }) {
  const { cell, onCellSelectionChange } = useNotebookCellFacts()

  return (
    <>
      <NotebookCanvas
        record={record}
        blocks={[sheetBlock]}
        isLoading={false}
        error={null}
        onRetry={() => {}}
        client={fakeClient}
        queryClient={queryClient}
        collaborationWorkspaceId={WORKSPACE}
        collaborationRole="member"
        onCellSelectionChange={onCellSelectionChange}
      />
      <NotebookInspector
        record={record}
        links={[]}
        linksLoading={false}
        currentUserId="u1"
        currentUserName="Ada Lovelace"
        cell={cell}
      />
    </>
  )
}

function seededQueryClient() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })

  queryClient.setQueryData(['sheet-instance', INSTANCE], sheetInstance())
  queryClient.setQueryData(['sheet-instance-embeddings', INSTANCE], {
    embeddings: [],
    count: 0,
  })

  return queryClient
}

function renderRoot(queryClient: QueryClient, surface: ReactNode) {
  const root = createRootRoute({
    component: () => surface,
  })

  const router = createRouter({
    routeTree: root,
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })

  return render(
    <QueryClientProvider client={queryClient}>
      <SheetGridRendererContext.Provider value={RecordingGrid}>
        <RouterProvider router={router} />
      </SheetGridRendererContext.Provider>
    </QueryClientProvider>,
  )
}

function renderSurfaces() {
  const queryClient = seededQueryClient()

  return renderRoot(queryClient, <NotebookSurfaces queryClient={queryClient} />)
}

describe('NotebookCanvas, archived', () => {
  const archived = { ...record, archivedAt: '2026-07-19T12:00:00.000Z' }

  /** Answers the revision's stored sheet and nothing else. */
  const revisionClient: DataClient = {
    ...fakeClient,
    list: async <T,>(resource: string): Promise<T[]> => {
      if (resource !== 'revision_sheet_evidence') return []

      const row = {
        block_id: 'b1',
        instance_id: INSTANCE,
        instance_revision: 1,
        source_definition_version_id: null,
        instance_state: {},
        dataset_versions: [],
        composed_grid: {
          columns: [{ id: FIELD_LOAD, label: 'Load' }],
          rowKeys: [ROW_1],
          rows: [['7.25']],
        },
      }

      // SAFETY: the one row this double answers is the wire shape the page reads.
      return [row] as T[]
    },
  }

  function renderArchived(
    shown: NotebookRecord,
    submittedRevisionId: string | undefined,
    client: DataClient,
  ) {
    const queryClient = seededQueryClient()

    return renderRoot(
      queryClient,
      <NotebookCanvas
        record={shown}
        blocks={[sheetBlock]}
        isLoading={false}
        error={null}
        onRetry={() => {}}
        client={client}
        queryClient={queryClient}
        submittedRevisionId={submittedRevisionId}
      />,
    )
  }

  it('shows a draft its own sheet, read-only', async () => {
    renderArchived(archived, undefined, revisionClient)
    await waitFor(() => expect(gridRender).toHaveBeenCalled())
    expect(gridRender.mock.lastCall?.[0]).toMatchObject({
      spareRows: 0,
      columns: [{ readOnly: true }, { readOnly: true }],
    })
    expect(
      screen.queryByText(/Frozen sheet evidence is unavailable/),
    ).toBeNull()
  })

  it('shows the frozen sheet while a submitted version covers it', async () => {
    renderArchived(archived, 'revision-a', revisionClient)
    expect(await screen.findByText('7.25')).toBeTruthy()
    expect(gridRender).not.toHaveBeenCalled()
  })

  it('never falls back to the live sheet when frozen values are missing', async () => {
    renderArchived(archived, 'revision-a', fakeClient)
    expect(
      await screen.findByText(/Frozen sheet evidence is unavailable/),
    ).toBeTruthy()
    cleanup()
    renderArchived(
      { ...archived, lockedAt: '2026-07-19', lockedByRevisionId: 'revision-a' },
      undefined,
      fakeClient,
    )
    expect(
      await screen.findByText(/Frozen sheet evidence is unavailable/),
    ).toBeTruthy()
    expect(gridRender).not.toHaveBeenCalled()
  })
})

describe('NotebookInspector — selected Sheet cell (EXP-04.4)', () => {
  it('describes the cell the grid selected while Comments and History keep their panels', async () => {
    const user = userEvent.setup()

    const comments = vi
      .spyOn(commentsData, 'fetchCommentsForRecord')
      .mockResolvedValue([])

    const timeline = vi
      .spyOn(notebookExperience, 'fetchRecordTimeline')
      .mockResolvedValue([])

    const revisions = vi
      .spyOn(notebookExperience, 'fetchRevisionsForRecord')
      .mockResolvedValue([])

    renderSurfaces()
    await waitFor(() => expect(gridRender).toHaveBeenCalled())

    expect(screen.getByTestId('sheet-grid').getAttribute('data-columns')).toBe(
      `${FIELD_TURBIDITY},${FIELD_LOAD}`,
    )
    expect(screen.queryByText(/Clarification runs · row/)).toBeNull()

    // SAFETY: the grid double records the props it was rendered with, so the last recorded call's first argument is the grid's props.
    const props = gridRender.mock.lastCall?.[0] as SheetbaseGridProps
    act(() =>
      props.onSelectionChange?.({
        rowIndex: 1,
        rowId: ROW_2,
        columnId: FIELD_LOAD,
        rowIds: [ROW_1, ROW_2],
        columnIds: [FIELD_LOAD],
        input: '45',
      }),
    )

    expect(
      await screen.findByText('Clarification runs · row 2 · Load'),
    ).toBeTruthy()
    expect(screen.getByText('45')).toBeTruthy()
    expect(screen.getAllByText('mg/L').length).toBeGreaterThan(0)
    expect(
      screen.getAllByText('Above the allowed range 1–30 mg/L · flagged').length,
    ).toBeGreaterThan(0)

    expect(screen.getByText('EXP-2025-0001')).toBeTruthy()

    await user.click(screen.getByRole('tab', { name: 'Comments' }))
    expect(
      await screen.findByText('No comments yet on this record'),
    ).toBeTruthy()
    await user.click(screen.getByRole('tab', { name: 'History' }))
    expect(await screen.findByText('No submitted revisions yet')).toBeTruthy()

    comments.mockRestore()
    timeline.mockRestore()
    revisions.mockRestore()
  })

  it('leaves Properties to the record when no cell is selected', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    const root = createRootRouteWithContext<{ auth: null }>()({
      component: () => (
        <NotebookInspector record={record} links={[]} linksLoading={false} />
      ),
    })

    const router = createRouter({
      routeTree: root,
      history: createMemoryHistory({ initialEntries: ['/'] }),
      context: { auth: null },
    })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )
    expect(await screen.findByText('EXP-2025-0001')).toBeTruthy()
    expect(screen.queryByText('Selected cell')).toBeNull()
    expect(screen.queryByText('Validation')).toBeNull()
  })
})

describe('StickyRecordHeader — notebook title', () => {
  function renderHeader({
    headerRecord,
    search,
    onReopenTask,
    signatureToGive,
  }: {
    headerRecord: NotebookRecord
    search: TestSearch
    onReopenTask?: (task: 'submit' | 'sign') => void
    signatureToGive?: boolean
  }) {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    })

    const root = createRootRoute()

    const notebook = createRoute({
      getParentRoute: () => root,
      path: '/records/$recordId/notebook',
      validateSearch: (input: Record<string, string | undefined>): TestSearch =>
        input,
      component: () => (
        <StickyRecordHeader
          record={headerRecord}
          projectName="Project"
          projectId="p1"
          currentUserId="u1"
          currentUserName="Ada Lovelace"
          workspaceId={WORKSPACE}
          onReopenTask={onReopenTask}
          signatureToGive={signatureToGive}
        />
      ),
    })

    const catchAll = createRoute({
      getParentRoute: () => root,
      path: '/$',
      component: () => null,
    })

    const params = new URLSearchParams()

    for (const [key, value] of Object.entries(search))
      if (value !== undefined) params.set(key, value)

    const query = params.toString()

    const router = createRouter({
      routeTree: root.addChildren([notebook, catchAll]),
      history: createMemoryHistory({
        initialEntries: [
          `/records/${headerRecord.id}/notebook${query ? `?${query}` : ''}`,
        ],
      }),
    })

    return {
      router,
      ...render(
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router} />
        </QueryClientProvider>,
      ),
    }
  }

  it.each([undefined, 'sign'] as const)(
    'keeps a background notebook’s reopen=%s and return params separate from the active browser URL',
    async (backgroundTask) => {
      const address = window.location.href
      window.history.replaceState(null, '', '?reopen=submit&returnTo=%2Factive')
      const activeReopen = vi.fn()
      const backgroundReopen = vi.fn()

      const activeSearch = {
        reopen: 'submit',
        returnTo: '/active',
        tab: 'notebook',
      }

      const backgroundSearch = {
        reopen: backgroundTask,
        returnTo: '/background',
        revision: 'revision-b',
      }

      try {
        const active = renderHeader({
          headerRecord: { ...record, id: 'rA' },
          search: activeSearch,
          onReopenTask: activeReopen,
        })

        const background = renderHeader({
          headerRecord: {
            ...record,
            id: 'rB',
            lockedAt: backgroundTask ? '2026-10-22' : null,
            lockedByRevisionId: backgroundTask ? 'revision-b' : null,
          },
          search: backgroundSearch,
          onReopenTask: backgroundReopen,
        })

        await waitFor(() => expect(activeReopen).toHaveBeenCalledWith('submit'))

        if (backgroundTask)
          await waitFor(() =>
            expect(backgroundReopen).toHaveBeenCalledWith('sign'),
          )
        else expect(backgroundReopen).not.toHaveBeenCalled()

        await waitFor(() => {
          expect(active.router.state.location.search).toMatchObject({
            returnTo: '/active',
            tab: 'notebook',
          })
          expect(active.router.state.location.search).not.toHaveProperty(
            'reopen',
          )
        })

        if (backgroundTask)
          await waitFor(() => {
            expect(background.router.state.location.search).toMatchObject({
              returnTo: '/background',
              revision: 'revision-b',
            })
            expect(background.router.state.location.search).not.toHaveProperty(
              'reopen',
            )
          })
        else
          expect(background.router.state.location.search).toMatchObject({
            returnTo: '/background',
            revision: 'revision-b',
          })

        expect(window.location.search).toBe('?reopen=submit&returnTo=%2Factive')
      } finally {
        window.history.replaceState(null, '', address)
      }
    },
  )

  it('offers Sign on a locked notebook only while a signature is left to give', async () => {
    const lockedRecord = {
      ...record,
      lockedAt: '2026-10-22',
      lockedByRevisionId: 'revision-b',
    }

    const first = renderHeader({
      headerRecord: lockedRecord,
      search: {},
      signatureToGive: true,
    })

    expect(
      await within(first.container).findByRole('button', { name: 'Sign' }),
    ).toBeTruthy()
    first.unmount()

    const second = renderHeader({
      headerRecord: lockedRecord,
      search: {},
      signatureToGive: false,
    })

    expect(
      within(second.container).queryByRole('button', { name: 'Sign' }),
    ).toBeNull()
  })

  it('puts the title back when the rename is refused', async () => {
    const update = vi
      .spyOn(notebookExperience, 'updateExperimentMetadata')
      .mockRejectedValue(new Error('The record is locked.'))

    renderHeader({
      headerRecord: { ...record, id: 'r1' },
      search: {},
    })

    const user = userEvent.setup()

    const title = await screen.findByRole<HTMLInputElement>('textbox', {
      name: 'Notebook title',
    })

    await user.clear(title)
    await user.type(title, 'Renamed record')
    await user.tab()

    await waitFor(() => expect(update).toHaveBeenCalled())
    await waitFor(() => expect(title.value).toBe('Virus Stability at 4C'))

    update.mockRestore()
  })
})
