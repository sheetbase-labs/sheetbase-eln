import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ProjectsPage } from './projects-page'
import {
  PageCreateProvider,
  useRunPageCreate,
} from '#/components/shell/page-create'
import { toast } from '#/components/ui/sonner'
import { WorkspaceNavigationContext } from '#/components/workspace/workspace-navigation'
import { projectDataClient } from './project-data'
import { notebookDataClient } from '#/lib/notebook-data'
import type { ProjectsSearch } from './projects-page'
import type { ProjectRow } from './types'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

beforeEach(() => {
  vi.spyOn(projectDataClient, 'list').mockResolvedValue([])
  vi.spyOn(projectDataClient, 'rpc').mockResolvedValue({})
  vi.spyOn(notebookDataClient, 'rpc').mockResolvedValue([])
})

function row(overrides: Partial<ProjectRow> = {}): ProjectRow {
  return {
    uuid: '00000000-0000-4000-8000-000000000320',
    id: 'PRJ-0217',
    name: 'AAV9 process transfer',
    client: 'CL-017',
    modality: 'AAV9',
    stage: 'Tech transfer',
    lead: 'Gareth P.',
    experiments: 14,
    status: { tone: 'progress', label: 'In progress' },
    archived: false,
    updated: 100,
    ...overrides,
  }
}

function TopBarNew() {
  const run = useRunPageCreate()

  return (
    <button type="button" onClick={() => run?.('project')}>
      Top bar New
    </button>
  )
}

async function renderPage(
  projects: ProjectRow[],
  search: ProjectsSearch = {},
  meId?: string,
  canCreate = true,
  state: {
    loading?: boolean
    error?: string | null
    onRetry?: () => void
    onOpenProject?: (p: ProjectRow) => void
    openInWorkspace?: (
      href: string,
      options?: { beside?: boolean; title?: string },
    ) => void
  } = {},
  setSearch: (patch: Partial<ProjectsSearch>) => void = () => {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  const root = createRootRoute()

  const listRoute = createRoute({
    getParentRoute: () => root,
    path: '/projects',
    component: () => (
      <PageCreateProvider>
        <TopBarNew />
        <WorkspaceNavigationContext
          value={state.openInWorkspace ? { open: state.openInWorkspace } : null}
        >
          <ProjectsPage
            projects={projects}
            me="Gareth P."
            meId={meId}
            canCreate={canCreate}
            loading={state.loading}
            error={state.error ?? null}
            onRetry={state.onRetry}
            onOpenProject={state.onOpenProject}
            search={search}
            setSearch={setSearch}
            onCreate={() => {}}
          />
        </WorkspaceNavigationContext>
      </PageCreateProvider>
    ),
  })

  const detail = createRoute({
    getParentRoute: () => root,
    path: '/projects/$projectId',
    component: () => null,
  })

  const catchAll = createRoute({
    getParentRoute: () => root,
    path: '/$',
    component: () => null,
  })

  const router = createRouter({
    routeTree: root.addChildren([listRoute, detail, catchAll]),
    history: createMemoryHistory({ initialEntries: ['/projects'] }),
  })

  await router.load()

  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

describe('ProjectsPage', () => {
  it('shows the clicked project in the side panel, and makes the name a link', async () => {
    const second = row({
      id: 'PRJ-0214',
      uuid: 'second',
      name: 'LVV stability',
    })

    await renderPage([row(), second])

    const name = screen.getByRole('link', { name: 'AAV9 process transfer' })
    expect(name.getAttribute('href')).toBe(
      '/projects/00000000-0000-4000-8000-000000000320',
    )

    expect(screen.queryByLabelText('Project details')).toBeNull()
    expect(screen.queryByText(/hidden by filter/)).toBeNull()

    fireEvent.click(
      screen
        .getAllByText('LVV stability')
        .find((el) => el.closest('tr'))!
        .closest('tr')!,
    )
    expect(
      within(screen.getByLabelText('Project details')).getByText(
        'LVV stability',
      ),
    ).toBeTruthy()
    expect(
      within(screen.getByLabelText('Project details')).getByRole('link', {
        name: 'LVV stability',
      }),
    ).toBeTruthy()
    expect(screen.queryByText('Open project')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Close details' }))
    expect(screen.queryByLabelText('Project details')).toBeNull()
  })

  it('opens name links in the pane, beside on Alt-click, and leaves modified links native', async () => {
    const open = vi.fn()
    await renderPage([row()], {}, undefined, true, { openInWorkspace: open })
    const name = screen.getByRole('link', { name: 'AAV9 process transfer' })
    const href = '/projects/00000000-0000-4000-8000-000000000320'
    expect(fireEvent.click(name, { altKey: true })).toBe(false)
    expect(open).toHaveBeenCalledWith(href, {
      beside: true,
      title: 'AAV9 process transfer',
    })

    for (const modifier of ['ctrlKey', 'metaKey', 'shiftKey']) {
      fireEvent.click(name, { [modifier]: true })
    }

    expect(open).toHaveBeenCalledTimes(1)
  })

  it('renders the design columns and tab counts', async () => {
    await renderPage([
      row(),
      row({
        id: 'PRJ-0214',
        name: 'LVV stability',
        status: { tone: 'review', label: 'In review' },
      }),
      row({ id: 'PRJ-0170', name: 'Old project', archived: true }),
    ])
    expect(screen.getByRole('heading', { name: 'Projects' })).toBeTruthy()
    expect(screen.getAllByText('PRJ-0217').length).toBeGreaterThan(0)
    expect(screen.getAllByText('CL-017').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Tech transfer').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Gareth P.').length).toBeGreaterThan(0)

    expect(screen.getAllByText('In progress').length).toBeGreaterThan(0)
  })

  it('hides archived projects on the All tab without a footer count', async () => {
    await renderPage([
      row(),
      row({
        id: 'PRJ-0214',
        name: 'LVV stability',
        status: { tone: 'review', label: 'In review' },
      }),
      row({ id: 'PRJ-0170', name: 'Old project', archived: true }),
    ])
    expect(screen.queryByText('Old project')).toBeNull()

    expect(
      screen.queryByRole('button', {
        name: 'Remove filter: status isn’t Archived',
      }),
    ).toBeNull()

    expect(screen.queryByText(/^2 projects$/)).toBeNull()
    expect(screen.queryByText(/hidden by filter/)).toBeNull()
  })

  it('says how many rows a search hides, and Show all brings them back', async () => {
    const setSearch = vi.fn()
    await renderPage(
      [row(), row({ id: 'PRJ-0214', name: 'LVV stability' })],
      { q: 'LVV' },
      undefined,
      true,
      {},
      setSearch,
    )
    expect(screen.queryByText('AAV9 process transfer')).toBeNull()
    expect(screen.getByText(/^1 hidden by filter/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }))
    expect(setSearch).toHaveBeenCalledWith({ q: undefined, filter: undefined })
  })

  it('hides archived projects while the list starts without them', async () => {
    await renderPage(
      [row(), row({ id: 'PRJ-0170', name: 'Old project', archived: true })],
      { tab: 'inprogress', archived: 'exclude' },
    )
    expect(screen.queryByText('Old project')).toBeNull()

    expect(
      screen.queryByRole('button', {
        name: 'Remove filter: status isn’t Archived',
      }),
    ).toBeNull()
    expect(screen.queryByText(/hidden by filter/)).toBeNull()
  })

  it('shows the empty state with no projects', async () => {
    await renderPage([])
    expect(screen.getByText('No projects yet')).toBeTruthy()
  })

  it('says access, not absence, when the person can view no project', async () => {
    vi.mocked(notebookDataClient.rpc).mockResolvedValueOnce([])
    await renderPage([])
    expect(
      await screen.findByText('No projects you can access yet'),
    ).toBeTruthy()
    expect(screen.queryByText('No projects yet')).toBeNull()
    expect(
      screen.getByText(/only the projects you have access to/),
    ).toBeTruthy()

    expect(
      screen.getAllByRole('button', { name: 'New project' }).length,
    ).toBeGreaterThan(0)
  })

  it('keeps the neutral copy while access is unknown', async () => {
    vi.mocked(notebookDataClient.rpc).mockImplementationOnce(
      () => new Promise(() => {}),
    )
    await renderPage([])
    expect(screen.getByText('No projects yet')).toBeTruthy()
  })

  it('the explicit Archived URL view includes archives but excludes active projects', async () => {
    await renderPage(
      [row(), row({ id: 'PRJ-0170', name: 'Old project', archived: true })],
      { tab: 'archived' },
    )
    expect(screen.getAllByText('Old project').length).toBeGreaterThan(0)
    expect(screen.queryByText('AAV9 process transfer')).toBeNull()
    expect(
      screen.queryByRole('button', {
        name: 'Remove filter: status isn’t Archived',
      }),
    ).toBeNull()
  })

  it('Mine uses the lead identity, not duplicate display names, and fields come from URL state', async () => {
    await renderPage(
      [
        row({ leadUserId: 'me' }),
        row({
          id: 'PRJ-0214',
          name: 'Other Gareth project',
          leadUserId: 'other',
        }),
      ],
      { tab: 'mine', fields: 'stage,experiments' },
      'me',
    )
    expect(screen.queryByText('Other Gareth project')).toBeNull()
    expect(screen.queryByRole('columnheader', { name: 'Stage' })).toBeNull()
    expect(
      screen.queryByRole('columnheader', { name: 'Experiments' }),
    ).toBeNull()
    expect(screen.getByRole('columnheader', { name: 'Client' })).toBeTruthy()
  })

  it('sorts by ID ascending, matching the label and the Name order', async () => {
    await renderPage(
      [
        row({ id: 'PRJ-0217' }),
        row({
          id: 'PRJ-0100',
          uuid: '00000000-0000-4000-8000-000000000100',
          name: 'Early project',
        }),
        row({
          id: 'PRJ-0320',
          uuid: '00000000-0000-4000-8000-000000000320',
          name: 'Late project',
        }),
      ],
      { sort: 'id' },
    )
    const table = screen.getByRole('table', { name: 'Projects' })

    const idCells = within(table)
      .getAllByRole('row')
      .slice(1)
      .map((tableRow) => within(tableRow).getAllByRole('cell')[0].textContent)

    expect(idCells).toEqual(['PRJ-0100', 'PRJ-0217', 'PRJ-0320'])
  })

  it('draws a group band above its projects, with the group and how many it holds', async () => {
    await renderPage([row(), row({ id: 'PRJ-0100', name: 'Second project' })], {
      group: 'stage',
    })
    const table = screen.getByRole('table', { name: 'Projects' })

    const band = within(table).getByText(
      (_, element) =>
        element?.tagName === 'SPAN' && element.textContent === 'Tech transfer2',
    )

    expect(band).toBeTruthy()
  })

  it('does not assert a project count while the read is unresolved', async () => {
    const resolved = await renderPage([
      row(),
      row({
        id: 'PRJ-0100',
        uuid: '00000000-0000-4000-8000-000000000100',
        name: 'Second project',
      }),
    ])

    expect(screen.getAllByText('2').length).toBeGreaterThan(0)
    resolved.unmount()

    const stalled = await renderPage([], {}, undefined, true, { loading: true })
    expect(screen.getByText('Loading projects…')).toBeTruthy()
    expect(screen.queryByText('0')).toBeNull()
    stalled.unmount()

    await renderPage([], {}, undefined, true, {
      error: 'The project list didn’t answer within 15 s.',
    })
    expect(screen.queryByText('0')).toBeNull()
  })

  it('states the read failure and offers a retry', async () => {
    const onRetry = vi.fn()
    await renderPage([], {}, undefined, true, {
      error: 'The project list didn’t answer within 15 s.',
      onRetry,
    })
    expect(screen.getByRole('alert').textContent).toMatch(
      /didn’t answer within 15 s/,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('disables the empty-state New project and says why when the role cannot create', async () => {
    await renderPage([], {}, undefined, false)
    const emptyState = screen.getByText('No projects yet').parentElement
    expect(emptyState).not.toBeNull()
    expect(
      // SAFETY: getByText above throws when the empty state is absent, so its container exists here.
      within(emptyState as HTMLElement)
        .getByRole('button', { name: 'New project' })
        .hasAttribute('disabled'),
    ).toBe(true)
    expect(
      // SAFETY: the same container as above; the assertion above re-checks it is there.
      within(emptyState as HTMLElement).getByText(/role can’t create projects/),
    ).toBeTruthy()
  })

  it('opens the create dialog from the top bar New even when the search update never lands', async () => {
    const setSearch = vi.fn()
    await renderPage([row()], {}, undefined, true, {}, setSearch)

    fireEvent.click(screen.getByRole('button', { name: 'Top bar New' }))

    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByLabelText('Name')).toBeTruthy()
    expect(setSearch).toHaveBeenCalledWith({ new: true })
  })

  it('opens the create dialog from the ?new=true URL the shell link carries', async () => {
    const setSearch = vi.fn()
    await renderPage([row()], { new: true }, undefined, true, {}, setSearch)

    expect(screen.getByRole('dialog')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(setSearch).toHaveBeenCalledWith({ new: undefined })
  })

  it('states why a create intent from the URL cannot open the dialog', async () => {
    const setSearch = vi.fn()

    const toastError = vi
      .spyOn(toast, 'error')
      .mockImplementation(() => 'toast-id')

    await renderPage([row()], { new: true }, undefined, false, {}, setSearch)

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(toastError).toHaveBeenCalledWith(
      expect.stringMatching(/role can’t create projects/i),
      expect.objectContaining({
        description: expect.stringMatching(/ask an admin/i),
      }),
    )
    expect(setSearch).toHaveBeenCalledWith({ new: undefined })
  })

  it('archives the selected projects only after the confirmation', async () => {
    vi.mocked(projectDataClient.list).mockResolvedValueOnce([{ role: 'owner' }])
    await renderPage(
      [row(), row({ id: 'PRJ-0100', name: 'Second project' })],
      {},
      'me',
    )

    await waitFor(() => expect(projectDataClient.list).toHaveBeenCalled())
    await act(async () => {})
    await waitFor(() =>
      expect(document.querySelector('tbody tr[data-index]')).not.toBeNull(),
    )
    const firstRow = document.querySelector('tbody tr[data-index]')

    if (!firstRow) throw new Error('no row')
    fireEvent.click(firstRow, { ctrlKey: true })

    fireEvent.click(screen.getByRole('button', { name: 'Archive 1' }))

    expect(projectDataClient.rpc).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Archive 1 project' }))
    await waitFor(() =>
      expect(projectDataClient.rpc).toHaveBeenCalledWith('archive_project', {
        p_project_id: '00000000-0000-4000-8000-000000000320',
      }),
    )
  })
})

describe('projects header reflows at 400 % zoom (QA4-zoom-projects)', () => {
  it('wraps the title row and the phone tab row', async () => {
    await renderPage([row()])

    const titleRow = screen.getByText('Projects', {
      selector: 'h1',
    }).parentElement

    expect(titleRow).not.toBeNull()
    expect(titleRow!.className).toContain('max-md:flex-wrap')

    const tabRows = screen
      .getAllByRole('navigation', { name: 'Project views' })
      .map((nav) => nav.parentElement)

    expect(tabRows).toHaveLength(2)

    const phoneRow = tabRows.find((el) =>
      el!.className.split(' ').includes('lg:hidden'),
    )

    expect(phoneRow).toBeDefined()
    expect(phoneRow!.className).toContain('flex-wrap')
  })
})
