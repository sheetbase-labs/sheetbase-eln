import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import axe from 'axe-core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { Route } from './inbox'
import { itemLink, rowKey, runLink } from '#/lib/work-items/inbox-rows'
import { ShortcutProvider } from '#/components/shortcuts/shortcut-provider'
import { WorkspaceNavigationContext } from '#/components/workspace/workspace-navigation'
import type { WorkspaceNavigation } from '#/components/workspace/workspace-navigation'
import { notebookDataClient } from '#/lib/notebook-data'
import type * as router from '@tanstack/react-router'
import type * as workItems from '#/lib/work-items/data'
import type { WorkItem } from '#/lib/work-items/data'
import { itemKey, itemTab, workItemType } from '#/lib/work-items/predicate'

/** The search the inbox page writes into its own address. */
interface InboxSearch {
  item?: string
  tab?: string
  type?: string
}

/** A navigate call that sets the tab, the type chip or the open row. */
interface SearchUpdaterCall {
  to?: string
  replace?: boolean
  search: (previous: InboxSearch) => InboxSearch
}

/** The inbox's page state, held between renders. */
interface InboxState {
  error: Error | null
  loading: boolean
  search: InboxSearch
}

const { navigate, items, state, invalidate, seen, listeners } = vi.hoisted(
  () => {
    const navigateMock = vi.fn()
    const invalidateMock = vi.fn()
    const seenKeys: string[] = []
    const seenSearch: InboxSearch = {}

    const workItems: WorkItem[] = [
      {
        kind: 'review_requested',
        recordId: 'record-1',
        identifier: 'EXP-0001',
        title: 'First review',
        projectId: 'project-1',
        reason: 'Review requested',
        dueAt: '2026-10-03T09:00:00.000Z',
        state: 'needs_action',
        createdAt: null,
      },
      {
        kind: 'data_issue',
        recordId: 'record-2',
        identifier: 'DS-0002',
        title: 'Second review',
        projectId: 'project-1',
        reason: 'Flagged value',
        dueAt: '2026-10-03T10:00:00.000Z',
        state: 'needs_action',
        createdAt: null,
      },
    ]

    const inboxState: InboxState = {
      error: null,
      loading: false,
      search: seenSearch,
    }

    return {
      navigate: navigateMock,
      invalidate: invalidateMock,
      items: workItems,
      seen: seenKeys,
      listeners: new Set<() => void>(),
      state: inboxState,
    }
  },
)

// oxlint-disable-next-line anti-slop/no-module-mocking -- The inbox takes its navigate, router and search from the router at render time; this double keeps the real router's location building and drives the recorded store.
vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof router>()
  const { useSyncExternalStore } = await import('react')

  const locationRouter = actual.createRouter({
    routeTree: actual.createRootRoute(),
    history: actual.createMemoryHistory({ initialEntries: ['/inbox'] }),
  })

  const inboxRouter = {
    invalidate,
    buildLocation: locationRouter.buildLocation,
  }

  return {
    ...actual,
    Link: ({ to, children }: { to?: unknown; children?: React.ReactNode }) => {
      const target = z.string().safeParse(to)

      return <a href={target.success ? target.data : '#'}>{children}</a>
    },
    useNavigate: () => navigate,
    useRouter: () => inboxRouter,
    useSearch: () =>
      useSyncExternalStore(
        (listener) => {
          listeners.add(listener)

          return () => listeners.delete(listener)
        },
        () => state.search,
      ),
  }
})

// oxlint-disable-next-line anti-slop/no-module-mocking -- Sonner mounts its own portal and store; the assertions read the mutation calls, not the toast markup.
vi.mock('#/components/ui/sonner', () => ({
  toast: Object.assign(vi.fn(), { error: vi.fn() }),
}))

// oxlint-disable-next-line anti-slop/no-module-mocking -- notebook-data opens its client at module scope; the recorded client below is what the assertions read.
vi.mock('#/lib/notebook-data', () => ({
  notebookDataClient: {
    list: vi.fn(async () => seen.map((item_key) => ({ item_key }))),
    rpc: vi.fn(async () => []),
  },
}))

// oxlint-disable-next-line anti-slop/no-module-mocking -- The work-item reads are the data under test; the page's own list, grouping and actions are what these tests exercise.
vi.mock('#/lib/work-items/data', async (importOriginal) => {
  const actual = await importOriginal<typeof workItems>()

  return {
    ...actual,
    useInboxPage: (tab: string, type?: string) => {
      const seenKeys = new Set(seen)
      const inTab = items.filter((item) => itemTab(item, seenKeys) === tab)

      const visible = inTab.filter(
        (item) => !type || workItemType(item.kind) === type,
      )

      const tabs = Object.fromEntries(
        ['needs-action', 'following', 'done-today'].map((t) => [
          t,
          items.filter((item) => itemTab(item, seenKeys) === t).length,
        ]),
      )

      const types = Object.fromEntries(
        ['reviews', 'data', 'runs', 'materials', 'lab', 'admin'].map((t) => [
          t,
          inTab.filter((item) => workItemType(item.kind) === t).length,
        ]),
      )

      return state.error
        ? {
            data: undefined,
            isLoading: false,
            isPending: false,
            isError: true,
            isFetching: false,
            error: state.error,
            refetch: vi.fn(),
          }
        : state.loading
          ? {
              data: undefined,
              isLoading: true,
              isPending: true,
              isError: false,
            }
          : {
              data: {
                pages: [{ items: visible, total: visible.length, tabs, types }],
              },
              isLoading: false,
              isPending: false,
              isError: false,
            }
    },
  }
})

beforeEach(() => {
  navigate.mockImplementation(
    (arg: { search?: (previous: InboxSearch) => InboxSearch }) => {
      // oxlint-disable-next-line anti-slop/no-runtime-typeof -- navigate is also called with a plain search object; only the functional updater form re-renders the recorded store.
      if (typeof arg.search === 'function') {
        state.search = arg.search(state.search)
        listeners.forEach((listener) => listener())
      }
    },
  )
})

const witnessItem: WorkItem = {
  kind: 'witness_requested',
  recordId: 'live-record-1',
  revisionId: 'frozen-revision-2',
  identifier: 'EXP-0003',
  title: 'Witness target',
  projectId: 'project-1',
  reason: 'Witness requested for the frozen revision',
  dueAt: '2026-10-03T11:00:00.000Z',
  state: 'overdue',
  createdAt: null,
  sourceType: 'signature_witness_request',
  sourceId: 'witness-request-3',
}

afterEach(() => {
  cleanup()
  navigate.mockReset()
  invalidate.mockReset()
  state.error = null
  state.loading = false
  state.search = {}
  seen.length = 0
  items.splice(2)
})

function renderInbox(workspace: WorkspaceNavigation | null = null) {
  const Inbox = Route.options.component

  if (!Inbox) throw new Error('inbox route has no component')

  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ShortcutProvider definitions={[]}>
        <WorkspaceNavigationContext value={workspace}>
          <Inbox />
        </WorkspaceNavigationContext>
      </ShortcutProvider>
    </QueryClientProvider>,
  )
}

function currentRow() {
  return document.querySelector('li[aria-current]')
}

describe('Inbox accessibility', () => {
  it('lists its rows as a valid list a screen reader can walk', async () => {
    const { container } = renderInbox()

    const results = await axe.run(container, {
      runOnly: ['list', 'listitem', 'aria-required-children'],
    })

    expect(results.violations.map((v) => v.id)).toEqual([])

    const list = container.querySelector('[role="list"]')

    expect(list).not.toBeNull()
  })
})

describe('Inbox needs-action predicate (QA2-Inbox-1)', () => {
  it('counts only unseen items, so a seen item leaves Needs action for Done today', async () => {
    seen.push('review_requested:record-1')
    const { getByRole, queryByRole } = renderInbox()
    // The seen read is async, so the counts settle after it answers.
    await waitFor(() =>
      expect(getByRole('tab', { name: /^Needs action/ }).textContent).toMatch(
        /1$/,
      ),
    )
    expect(getByRole('tab', { name: /^Done today/ }).textContent).toMatch(/1$/)
    expect(queryByRole('button', { name: /First review/ })).toBeNull()
    expect(getByRole('button', { name: /Second review/ })).toBeTruthy()
  })

  it('shows an unknown count, not zero, while the read is outstanding', () => {
    state.loading = true
    const { getByRole, queryByText } = renderInbox()
    expect(getByRole('tab', { name: /^Needs action/ }).textContent).toMatch(
      /—$/,
    )
    expect(getByRole('button', { name: /^Reviews/ }).textContent).toMatch(/—$/)
    expect(queryByText('Loading…')).toBeTruthy()
  })
})

describe('Inbox witness presentation (REV-02)', () => {
  it('uses the exact frozen revision and preserves the witness request identity', () => {
    expect(itemLink(witnessItem)).toEqual({
      to: '/review/$revisionId',
      params: { revisionId: 'frozen-revision-2' },
      search: { signatureMeaning: 'witnessed' },
    })
    expect(rowKey(witnessItem)).toBe('witness-request-3')
    expect(itemKey(witnessItem)).toBe('witness_requested:witness-request-3')
  })

  it.each([undefined, null])(
    'does not infer a frozen revision from the live record when revisionId is %s',
    (revisionId) => {
      expect(itemLink({ ...witnessItem, revisionId })).toEqual({ to: '/inbox' })
    },
  )

  it('lists actionable witnesses in Reviews with review tone and opens the exact signing target', () => {
    items.push(witnessItem)
    const { getByRole, queryByRole } = renderInbox()
    fireEvent.click(getByRole('button', { name: /^Reviews 2$/ }))
    const row = getByRole('button', { name: /Witness target/ })
    // A waiting review leads the list in its own group, and a witness request
    // still says what it is in its second line.
    expect(row.textContent).toContain('Witness requested')
    expect(getByRole('list', { name: 'Inbox items' }).textContent).toContain(
      'Waiting on your review',
    )
    fireEvent.click(row)
    fireEvent.keyDown(window, { key: 'Enter' })
    expect(navigate).toHaveBeenCalledWith({
      to: '/review/$revisionId',
      params: { revisionId: 'frozen-revision-2' },
      search: { signatureMeaning: 'witnessed' },
    })
    fireEvent.click(getByRole('tab', { name: /^Following/ }))
    expect(queryByRole('button', { name: /Witness target/ })).toBeNull()
  })
})

describe('Inbox page activation', () => {
  it('opens an item in the same pane, and beside on Alt-click', () => {
    items.push(witnessItem)
    const open = vi.fn()
    const { getByRole } = renderInbox({ open })
    fireEvent.click(getByRole('button', { name: /Witness target/ }))
    expect(open).not.toHaveBeenCalled()
    expect(navigate).toHaveBeenCalledWith({
      to: '/review/$revisionId',
      params: { revisionId: 'frozen-revision-2' },
      search: { signatureMeaning: 'witnessed' },
    })
  })

  it('opens the exact review revision and meaning beside without substituting the live record', () => {
    items.push(witnessItem)
    const open = vi.fn()
    const { getByRole, queryByLabelText } = renderInbox({ open })
    fireEvent.click(getByRole('button', { name: /Witness target/ }), {
      altKey: true,
    })
    expect(open).toHaveBeenCalledWith(
      '/review/frozen-revision-2?signatureMeaning=witnessed',
      { beside: true, title: 'Witness target' },
    )
    expect(queryByLabelText('Item details')).toBeNull()
  })

  it('opens an item in a pane below on Alt+Shift-click, not as a range select', () => {
    items.push(witnessItem)
    const open = vi.fn()
    const { getByRole } = renderInbox({ open })
    fireEvent.click(getByRole('button', { name: /Witness target/ }), {
      altKey: true,
      shiftKey: true,
    })
    expect(open).toHaveBeenCalledWith(
      '/review/frozen-revision-2?signatureMeaning=witnessed',
      { beside: true, below: true, title: 'Witness target' },
    )
  })

  it('preserves the exact live dataset row and field in a pane destination', () => {
    items.push({
      ...items[1],
      recordId: null,
      title: 'Flagged titre',
      sourceId: 'flag-9',
      sourceType: 'dataset_value_flag',
      datasetId: 'ds-7',
      rowId: 'row-903',
      fieldId: 'titre',
    })
    const open = vi.fn()
    const { getByRole } = renderInbox({ open })
    fireEvent.click(getByRole('button', { name: /Flagged titre/ }), {
      altKey: true,
    })
    expect(open).toHaveBeenCalledWith(
      '/datasets/ds-7/rows?row=row-903&field=titre&live=true',
      { beside: true, title: 'Flagged titre' },
    )
  })
})

describe('Inbox list shortcuts (SHELL-03.3)', () => {
  it('uses exact failure source identities and actionable parser/connector targets', () => {
    const fileFailure: WorkItem = {
      ...items[1],
      recordId: null,
      identifier: 'same.csv',
      sourceType: 'dataset_import_file',
      sourceId: 'file-one',
      parserVersionId: 'version-one',
    }

    expect(itemKey(fileFailure)).not.toEqual(
      itemKey({ ...fileFailure, sourceId: 'file-two' }),
    )
    expect(rowKey(fileFailure)).toBe('file-one')
    expect(itemLink(fileFailure)).toEqual({
      to: '/settings/lab/instruments',
      search: { fileId: 'file-one', versionId: 'version-one' },
    })
    expect(
      itemLink({
        ...fileFailure,
        sourceType: 'connector_run',
        sourceId: 'run-one',
        connectorId: 'connector-one',
      }),
    ).toEqual({
      to: '/settings/workspace/integrations/$connectorId',
      params: { connectorId: 'connector-one' },
    })
  })

  it('sends a failed or waiting run to the run, or at least to its pipeline', () => {
    expect(runLink('run-7')).toEqual({
      to: '/pipelines/runs/$runId',
      params: { runId: 'run-7' },
    })

    const failed: WorkItem = {
      ...items[1],
      kind: 'run_failed',
      recordId: null,
      identifier: 'glucose_trend',
    }

    expect(itemLink(failed)).toEqual({
      to: '/pipelines',
      search: { q: 'glucose_trend' },
    })
  })

  it('moves the selection with J and K', () => {
    renderInbox()
    expect(currentRow()?.textContent).toContain('First review')
    fireEvent.keyDown(window, { key: 'j' })
    expect(currentRow()?.textContent).toContain('Second review')
    fireEvent.keyDown(window, { key: 'k' })
    expect(currentRow()?.textContent).toContain('First review')
  })

  it('moves the selection with the arrow keys', () => {
    renderInbox()
    fireEvent.keyDown(window, { key: 'ArrowDown' })
    expect(currentRow()?.textContent).toContain('Second review')
    fireEvent.keyDown(window, { key: 'ArrowUp' })
    expect(currentRow()?.textContent).toContain('First review')
  })

  it('adds the current row with X without moving it, and Space does not select', () => {
    const { getAllByRole, getByRole } = renderInbox()
    fireEvent.keyDown(window, { key: ' ' })
    expect(
      getByRole('button', { name: /First review/ }).getAttribute(
        'aria-pressed',
      ),
    ).toBe('false')
    fireEvent.keyDown(window, { key: 'x' })
    fireEvent.keyDown(window, { key: 'j' })
    fireEvent.keyDown(window, { key: 'x' })
    expect(
      getByRole('button', { name: /First review/ }).getAttribute(
        'aria-pressed',
      ),
    ).toBe('true')
    expect(
      getByRole('button', { name: /Second review/ }).getAttribute(
        'aria-pressed',
      ),
    ).toBe('true')
    expect(currentRow()?.textContent).toContain('Second review')
    expect(
      getAllByRole('status').some(
        (status) => status.textContent === '2 selected',
      ),
    ).toBe(true)
    fireEvent.click(getByRole('button', { name: 'Clear selection' }))
    expect(
      getByRole('button', { name: /Second review/ }).getAttribute(
        'aria-pressed',
      ),
    ).toBe('false')
  })

  it('opens the selected row with Enter', () => {
    renderInbox()
    fireEvent.keyDown(window, { key: 'Enter' })
    expect(navigate).toHaveBeenCalledWith({
      to: '/records/$recordId',
      params: { recordId: 'record-1' },
    })
  })

  it('focuses the type filter with /', () => {
    renderInbox()
    fireEvent.keyDown(window, { key: '/' })
    expect(document.activeElement?.textContent).toContain('All types')
  })

  it('ignores the list shortcuts while typing in a field', () => {
    renderInbox()
    const input = document.createElement('input')
    document.body.append(input)
    fireEvent.keyDown(input, { key: 'j' })
    expect(currentRow()?.textContent).toContain('First review')
  })
})

describe('Inbox failure and filter honesty (QA-013, QA-014, QA-015)', () => {
  it('states a failed read instead of presenting it as an empty inbox', () => {
    state.error = new Error('The work list is unavailable')
    const { getByRole, getByText, queryByText } = renderInbox()
    expect(getByText('Couldn’t load your inbox')).toBeTruthy()
    expect(getByText('The work list is unavailable')).toBeTruthy()
    expect(queryByText('Nothing here')).toBeNull()
    expect(getByRole('button', { name: 'Try again' })).toBeTruthy()
  })

  it('offers no type filter that can never match, while the Following tab stays', () => {
    const { getByRole, queryByRole } = renderInbox()
    expect(getByRole('tab', { name: /^Following/ })).toBeTruthy()
    expect(queryByRole('button', { name: /^Following/ })).toBeNull()
  })

  it('refreshes the shell counts when the inbox is marked seen', async () => {
    const { getByRole } = renderInbox()
    fireEvent.click(getByRole('button', { name: 'Mark all seen' }))
    await waitFor(() => expect(invalidate).toHaveBeenCalled())
  })
})

describe('Inbox list matches the active filter (QA3-lists-inbox-1)', () => {
  const laterReview: WorkItem = {
    kind: 'review_requested',
    recordId: 'record-1',
    identifier: 'EXP-0001',
    title: 'First review',
    projectId: 'project-1',
    reason: 'Review requested',
    dueAt: null,
    state: 'needs_action',
    createdAt: null,
  }

  // Twelve live data issues share one dataset identifier, so `rowKey` alone is
  // not unique among the rendered siblings.
  const duplicateKeyIssues: WorkItem[] = Array.from({ length: 12 }, (_, n) => ({
    kind: 'data_issue' as const,
    recordId: null,
    identifier: 'DS-0323',
    title: `Data issue ${n}`,
    projectId: 'project-1',
    reason: 'Flagged value',
    dueAt: null,
    state: 'needs_action' as const,
    createdAt: null,
  }))

  it('renders only the rows the active type chip admits', () => {
    const base = items.slice(0, 2)
    items.length = 0
    items.push(...duplicateKeyIssues, laterReview)

    try {
      const { getByRole, queryByRole } = renderInbox()
      // Every row is undated, so the Later bucket is the tab's only group and
      // opens expanded; there is nothing left to expand.
      expect(document.querySelectorAll('li')).toHaveLength(13)
      expect(queryByRole('button', { name: /^Later · / })).toBeNull()
      fireEvent.click(getByRole('button', { name: /^Reviews 1$/ }))
      const rows = document.querySelectorAll('li')
      expect(rows).toHaveLength(1)
      expect(rows[0].textContent).toContain('First review')
      fireEvent.click(getByRole('button', { name: /^Data issues 12$/ }))
      expect(document.querySelectorAll('li')).toHaveLength(12)
    } finally {
      items.length = 0
      items.push(...base)
    }
  })
})

describe('Inbox Later bucket default (QA3-lists-inbox-2)', () => {
  it('opens the Later rows when they are the only group the tab renders', () => {
    const base = items.slice(0, 2)
    items.length = 0
    // Reviews lead in their own group, so the Later bucket holds other kinds.
    items.push(
      ...base.map((i) => ({ ...i, dueAt: null, kind: 'data_issue' as const })),
    )

    try {
      const { getByRole, queryByRole } = renderInbox()
      expect(document.querySelectorAll('li')).toHaveLength(2)
      expect(queryByRole('button', { name: /^Later · / })).toBeNull()
      // The bucket can still be collapsed explicitly, and then expanded again.
      fireEvent.click(getByRole('button', { name: 'Collapse' }))
      expect(document.querySelectorAll('li')).toHaveLength(0)
      fireEvent.click(getByRole('button', { name: /^Later · 2 items$/ }))
      expect(document.querySelectorAll('li')).toHaveLength(2)
    } finally {
      items.length = 0
      items.push(...base)
    }
  })

  it('keeps Later behind its button while a due-dated group is on the tab', () => {
    const base = items.slice(0, 2)
    items.length = 0
    items.push(...base, {
      kind: 'data_issue',
      recordId: null,
      identifier: 'DS-0323',
      title: 'Undated flag',
      projectId: 'project-1',
      reason: 'Flagged value',
      dueAt: null,
      state: 'needs_action',
      createdAt: null,
    })

    try {
      const { getByRole } = renderInbox()
      // Today holds the due-dated pair; the undated flag stays behind the
      // bucket's own count.
      expect(document.querySelectorAll('li')).toHaveLength(2)
      fireEvent.click(getByRole('button', { name: /^Later · 1 items$/ }))
      expect(document.querySelectorAll('li')).toHaveLength(3)
    } finally {
      items.length = 0
      items.push(...base)
    }
  })

  it('states the tab total in the tab group header while Later is collapsed', () => {
    const base = items.slice(0, 2)
    items.length = 0
    items.push(
      ...base.map((i) => ({ ...i, state: 'done_today' as const })),
      ...Array.from({ length: 5 }, (_, n) => ({
        kind: 'data_issue' as const,
        recordId: `record-undated-${n}`,
        identifier: `DS-03${n}`,
        title: `Done and undated ${n}`,
        projectId: 'project-1',
        reason: 'Flagged value',
        dueAt: null,
        state: 'done_today' as const,
        createdAt: null,
      })),
    )

    try {
      const { getByRole } = renderInbox()
      fireEvent.click(getByRole('tab', { name: /^Done today/ }))
      // The tab strip reads 7; the header states the same total, with the
      // undated 5 accounted for by the bucket button below.
      expect(document.querySelectorAll('li')).toHaveLength(2)
      expect(
        document.querySelector('[role="list"] [role="presentation"]')
          ?.textContent,
      ).toBe('Done today7')
      expect(getByRole('button', { name: /^Later · 5 items$/ })).toBeTruthy()
    } finally {
      items.length = 0
      items.push(...base)
    }
  })
})

describe('Inbox marking and empty state (QA3-inbox-1, QA3-inbox-2)', () => {
  it('marks only the rows the active filter shows', async () => {
    const rpc = vi.mocked(notebookDataClient.rpc)
    const { getByRole } = renderInbox()
    fireEvent.click(getByRole('button', { name: /^Reviews 1$/ }))
    fireEvent.click(getByRole('button', { name: 'Mark all seen' }))
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('mark_work_items_seen', {
        p_item_keys: ['review_requested:record-1'],
      }),
    )
  })

  it('disables Mark all seen on a tab with nothing to mark', () => {
    const { getByRole } = renderInbox()
    fireEvent.click(getByRole('tab', { name: /^Following/ }))
    expect(
      getByRole('button', { name: 'Mark all seen' }).hasAttribute('disabled'),
    ).toBe(true)
  })

  it('offers only the types that have something in them, and says nothing the page shows twice', () => {
    const { queryByRole, queryByText } = renderInbox()
    expect(queryByRole('button', { name: /^Materials/ })).toBeNull()
    expect(queryByRole('button', { name: /^Access & admin/ })).toBeNull()
    expect(queryByRole('button', { name: /^Reviews 1$/ })).toBeTruthy()
    expect(queryByText('Everything waiting on you, across projects')).toBeNull()
    expect(queryByText(/Sorted by due date/)).toBeNull()
  })

  it('does not claim nothing needs action on the Done today tab', () => {
    const { getByRole, getByText, queryByText } = renderInbox()
    fireEvent.click(getByRole('tab', { name: /^Done today/ }))
    expect(queryByText('Nothing needs your action right now.')).toBeNull()
    expect(
      getByText('Nothing has been marked seen or done today.'),
    ).toBeTruthy()
  })
})

describe('Inbox URL and tab keyboard (QA3-inbox-3, QA3-inbox-4)', () => {
  it('restores the default tab and filter when Back removes the URL parameters', () => {
    const view = renderInbox()
    fireEvent.click(view.getByRole('tab', { name: /^Following/ }))
    expect(
      view
        .getByRole('tab', { name: /^Following/ })
        .getAttribute('aria-selected'),
    ).toBe('true')
    state.search = {}
    const Inbox = Route.options.component!
    // Rerender the same mounted route, as a history navigation does.
    view.rerender(
      <QueryClientProvider client={new QueryClient()}>
        <ShortcutProvider definitions={[]}>
          <Inbox />
        </ShortcutProvider>
      </QueryClientProvider>,
    )
    expect(
      view
        .getByRole('tab', { name: /^Needs action/ })
        .getAttribute('aria-selected'),
    ).toBe('true')
    expect(view.getByRole('button', { name: /First review/ })).toBeTruthy()
    expect(
      view
        .getByRole('button', { name: 'All types' })
        .getAttribute('aria-pressed'),
    ).toBe('true')
  })

  it('writes the tab into the URL so a reload follows the list', () => {
    const { getByRole } = renderInbox()
    fireEvent.click(getByRole('tab', { name: /^Following/ }))

    const tabCall: SearchUpdaterCall = navigate.mock.calls[0][0]

    expect(tabCall.to).toBe('/inbox')
    expect(tabCall.search({ type: 'reviews' })).toEqual({
      type: undefined,
      tab: 'following',
    })
  })

  it('writes the type chip into the URL', () => {
    const { getByRole } = renderInbox()
    fireEvent.click(getByRole('button', { name: /^Reviews 1$/ }))

    const typeCall: SearchUpdaterCall = navigate.mock.calls[0][0]

    expect(typeCall.search({ type: undefined })).toEqual({ type: 'reviews' })
  })

  it('moves between tabs with the arrow keys and roves the tab stop', async () => {
    const user = userEvent.setup()
    const { getByRole } = renderInbox()
    const needs = getByRole('tab', { name: /^Needs action/ })
    needs.focus()
    await user.keyboard('{ArrowRight}')
    const following = getByRole('tab', { name: /^Following/ })
    expect(following.getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(following)
    expect(needs.getAttribute('tabindex')).toBe('-1')
    expect(following.getAttribute('tabindex')).toBe('0')

    await user.keyboard('{End}')
    const done = getByRole('tab', { name: /^Done today/ })
    expect(done.getAttribute('aria-selected')).toBe('true')
    await user.keyboard('{ArrowRight}')
    expect(needs.getAttribute('aria-selected')).toBe('true')
  })
})

describe('Inbox header fits the phone width (QA4-inbox-phone)', () => {
  it('keeps both header actions reachable without widening the page', () => {
    const { getByRole, getByText } = renderInbox()
    const row = getByText('Inbox', { selector: 'h1' }).parentElement
    expect(row).not.toBeNull()
    // On a phone the title row holds the main action and a More menu; the
    // other text buttons fold into More (the header's own guarantee), so the
    // row never runs past a 390px viewport. The title gives way first.
    expect(getByText('Inbox', { selector: 'h1' }).className).toContain(
      'max-md:truncate',
    )

    const actions = row!.querySelector('[data-list-actions]')

    expect(actions).not.toBeNull()
    expect(actions!.className).toContain(
      'max-md:[&_[data-slot=button]:not([data-variant=primary]):not([data-main]):not([data-size^=icon])]:hidden',
    )
    // Both actions stay in the header: "Mark all seen" is a real button,
    // "Notification settings" is a Link-based button (its role comes from Base
    // UI, so the shared Link mock leaves it roleless here).
    expect(
      row!.parentElement!.contains(getByText('Notification settings')),
    ).toBe(true)
    expect(
      row!.parentElement!.contains(
        getByRole('button', { name: 'Mark all seen' }),
      ),
    ).toBe(true)
  })
})

describe('Inbox selection lives in the URL', () => {
  it('opens on the row the address names', () => {
    state.search = { item: 'record-2' }
    renderInbox()
    expect(currentRow()?.textContent).toContain('Second review')
  })

  it('writes the chosen row to the address without adding history entries', () => {
    const { getByRole } = renderInbox()
    fireEvent.click(getByRole('button', { name: /Second review/ }))

    const call = navigate.mock.calls.find(([arg]) => arg?.replace !== undefined)

    expect(call).toBeTruthy()

    const arg: SearchUpdaterCall = call![0]

    expect(arg.replace).toBe(true)
    expect(arg.search({ tab: 'following' })).toEqual({
      tab: 'following',
      item: 'record-2',
    })
  })
})

describe('Inbox bulk select (Phase 4)', () => {
  it('marks only the selected items seen', async () => {
    const { getByRole } = renderInbox()
    fireEvent.click(getByRole('checkbox', { name: 'Select Second review' }))
    fireEvent.click(getByRole('button', { name: 'Mark selected seen' }))
    await waitFor(() =>
      expect(notebookDataClient.rpc).toHaveBeenCalledWith(
        'mark_work_items_seen',
        { p_item_keys: ['data_issue:record-2'] },
      ),
    )
  })

  it('offers nothing to mark when nothing is selected', () => {
    const { queryByRole } = renderInbox()
    expect(queryByRole('button', { name: 'Mark selected seen' })).toBeNull()
  })
})

describe('Inbox repeats', () => {
  function addRepeats() {
    for (const sourceId of ['run-2', 'run-1']) {
      items.push({
        kind: 'run_failed',
        recordId: null,
        identifier: 'tb-02-folder',
        title: 'Import failed: TB-02 results folder',
        projectId: null,
        reason: 'This file isn’t in the shape TB-02 CSV reads.',
        dueAt: '2026-10-03T11:00:00.000Z',
        state: 'needs_action',
        createdAt: null,
        sourceType: 'connector_run',
        sourceId,
        connectorId: 'connector-1',
      })
    }
  }

  it('folds items that repeat one another into one row that opens', () => {
    addRepeats()
    const { getAllByRole, getByRole } = renderInbox()

    const rows = () =>
      getAllByRole('button', { name: /Import failed: TB-02 results folder/ })

    expect(rows()).toHaveLength(1)
    fireEvent.click(getByRole('button', { name: 'Show all 2 of these' }))
    expect(rows()).toHaveLength(2)
    fireEvent.click(
      getByRole('button', { name: 'Fold these 2 back into one row' }),
    )
    expect(rows()).toHaveLength(1)
  })

  it('selects every folded item from the row that stands for them', async () => {
    addRepeats()
    const { getByRole } = renderInbox()
    fireEvent.click(
      getByRole('checkbox', {
        name: 'Select Import failed: TB-02 results folder',
      }),
    )
    fireEvent.click(getByRole('button', { name: 'Mark selected seen' }))
    await waitFor(() =>
      expect(notebookDataClient.rpc).toHaveBeenCalledWith(
        'mark_work_items_seen',
        { p_item_keys: ['run_failed:run-2', 'run_failed:run-1'] },
      ),
    )
  })
})
