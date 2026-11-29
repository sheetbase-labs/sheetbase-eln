import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ProjectsPage } from './projects-page'
import { WorkspaceNavigationContext } from '#/components/workspace/workspace-navigation'
import type { ProjectsSearch } from './projects-page'
import type { ProjectRow } from './types'
import type * as ProjectData from './project-data'
import type * as WorkspaceAccess from '#/lib/workspace-access'

const { dataClient, navigate } = vi.hoisted(() => ({
  navigate: vi.fn(),
  dataClient: {
    list: vi.fn<() => Promise<{ role: string }[]>>(async () => []),
    rpc: vi.fn<() => Promise<Record<string, never>>>(async () => ({})),
  },
}))

// oxlint-disable-next-line anti-slop/no-module-mocking -- The page reads its projects through a module-level client; this suite supplies the rows the screen renders, and every assertion stays on that rendering.
vi.mock('./project-data', async (importOriginal) => ({
  ...(await importOriginal<typeof ProjectData>()),
  projectDataClient: dataClient,
}))

const { assignments } = vi.hoisted(() => ({
  assignments: vi.fn<() => Promise<{ role: string }[]>>(async () => []),
}))

// oxlint-disable-next-line anti-slop/no-module-mocking -- Assignments are a server read the page only gates on; this suite supplies the role's answer.
vi.mock('#/lib/workspace-access', async (importOriginal) => ({
  ...(await importOriginal<typeof WorkspaceAccess>()),
  fetchMyProjectAssignments: assignments,
}))

// oxlint-disable-next-line anti-slop/no-module-mocking -- The file-route factory is bound to the generated route tree at build time; this suite renders the page component directly with the search the router would supply.
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigate,
  useSearch: () => ({}),
  Link: ({
    to,
    children,
    onClick,
  }: {
    to?: string
    children?: React.ReactNode
    onClick?: React.MouseEventHandler<HTMLAnchorElement>
  }) => (
    <a href={to ?? '#'} onClick={onClick}>
      {children}
    </a>
  ),
}))

const { toast } = vi.hoisted(() => ({
  toast: Object.assign(vi.fn(), { error: vi.fn() }),
}))

// oxlint-disable-next-line anti-slop/no-module-mocking -- Toasts render through a portal the page test does not mount; the suite asserts the calls it reports instead.
vi.mock('#/components/ui/sonner', () => ({ toast }))

afterEach(() => {
  cleanup()
  toast.mockClear()
  toast.error.mockClear()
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

function renderPage(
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
  // ProjectsPage reads project access through react-query, as the route does
  // inside the app's provider.
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  return render(
    <QueryClientProvider client={queryClient}>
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
    </QueryClientProvider>,
  )
}

describe('ProjectsPage', () => {
  // A row shows the project in the side panel (the design's quick view); its
  // name, there and in the row, opens the project page. Nothing shows until a
  // row is picked.
  it('shows the clicked project in the side panel, and makes the name a link', () => {
    const second = row({
      id: 'PRJ-0214',
      uuid: 'second',
      name: 'LVV stability',
    })

    renderPage([row(), second])

    const name = screen.getByRole('link', { name: 'AAV9 process transfer' })
    expect(name.getAttribute('href')).toBe('/projects/$projectId')

    // No row is shown before one is picked, and the footer has nothing to say.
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

  it('opens name links in the pane, beside on Alt-click, and leaves modified links native', () => {
    const open = vi.fn()
    renderPage([row()], {}, undefined, true, { openInWorkspace: open })
    const name = screen.getByRole('link', { name: 'AAV9 process transfer' })
    const href = '/projects/00000000-0000-4000-8000-000000000320'
    expect(fireEvent.click(name)).toBe(true)
    expect(open).not.toHaveBeenCalled()
    expect(fireEvent.click(name, { altKey: true })).toBe(false)
    expect(open).toHaveBeenCalledWith(href, {
      beside: true,
      title: 'AAV9 process transfer',
    })

    for (const modifier of ['ctrlKey', 'metaKey', 'shiftKey']) {
      expect(fireEvent.click(name, { [modifier]: true })).toBe(true)
    }

    expect(open).toHaveBeenCalledTimes(1)
  })

  it('renders the design columns and tab counts', () => {
    renderPage([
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
    // Tabs carry counts.
    expect(screen.getAllByText('In progress').length).toBeGreaterThan(0)
  })

  it('hides archived projects on the All tab without a footer count', () => {
    renderPage([
      row(),
      row({
        id: 'PRJ-0214',
        name: 'LVV stability',
        status: { tone: 'review', label: 'In review' },
      }),
      row({ id: 'PRJ-0170', name: 'Old project', archived: true }),
    ])
    expect(screen.queryByText('Old project')).toBeNull()
    // Hiding archived is how the list starts: no chip, no filter count.
    expect(
      screen.queryByRole('button', {
        name: 'Remove filter: status isn’t Archived',
      }),
    ).toBeNull()
    // The tab counts the rows; the footer speaks only when a search hides some.
    expect(screen.queryByText(/^2 projects$/)).toBeNull()
    expect(screen.queryByText(/hidden by filter/)).toBeNull()
  })

  it('says how many rows a search hides, and Show all brings them back', () => {
    const setSearch = vi.fn()
    renderPage(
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

  it('hides archived projects while the list starts without them', () => {
    renderPage(
      [row(), row({ id: 'PRJ-0170', name: 'Old project', archived: true })],
      { tab: 'inprogress', archived: 'exclude' },
    )
    expect(screen.queryByText('Old project')).toBeNull()
    // Hiding archived is how the list starts: no chip, no filter count.
    expect(
      screen.queryByRole('button', {
        name: 'Remove filter: status isn’t Archived',
      }),
    ).toBeNull()
    expect(screen.queryByText(/hidden by filter/)).toBeNull()
  })

  it('shows the empty state with no projects', () => {
    renderPage([])
    expect(screen.getByText('No projects yet')).toBeTruthy()
  })

  it('says access, not absence, when the person can view no project', async () => {
    // `my_project_permissions` returns no rows: the workspace may hold
    // projects, but this person can see none of them. Claiming "No projects
    // yet" here would be false, and counting the others would leak them.
    assignments.mockResolvedValueOnce([])
    renderPage([])
    expect(
      await screen.findByText('No projects you can access yet'),
    ).toBeTruthy()
    expect(screen.queryByText('No projects yet')).toBeNull()
    expect(
      screen.getByText(/only the projects you have access to/),
    ).toBeTruthy()
    // Creating a project stays available (the page header and the empty state
    // both offer it).
    expect(
      screen.getAllByRole('button', { name: 'New project' }).length,
    ).toBeGreaterThan(0)
  })

  it('keeps the neutral copy while access is unknown', () => {
    // No permission rows recorded yet (or the read failed): the UI must not
    // assert a denial it cannot prove.
    assignments.mockImplementationOnce(() => new Promise(() => {}))
    renderPage([])
    expect(screen.getByText('No projects yet')).toBeTruthy()
  })

  it('the explicit Archived URL view includes archives but excludes active projects', () => {
    renderPage(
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

  it('Mine uses the lead identity, not duplicate display names, and fields come from URL state', () => {
    renderPage(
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

  it('sorts by ID ascending, matching the label and the Name order', () => {
    renderPage(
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

  it('draws a group band above its projects, with the group and how many it holds', () => {
    renderPage([row(), row({ id: 'PRJ-0100', name: 'Second project' })], {
      group: 'stage',
    })
    const table = screen.getByRole('table', { name: 'Projects' })

    // The band reads as the group's name followed by its count.
    const band = within(table).getByText(
      (_, element) =>
        element?.tagName === 'SPAN' && element.textContent === 'Tech transfer2',
    )

    expect(band).toBeTruthy()
  })

  it('does not assert a project count while the read is unresolved', () => {
    const resolved = renderPage([
      row(),
      row({
        id: 'PRJ-0100',
        uuid: '00000000-0000-4000-8000-000000000100',
        name: 'Second project',
      }),
    ])

    // Known: the count is stated (header badge and the "All" tab agree).
    expect(screen.getAllByText('2').length).toBeGreaterThan(0)
    resolved.unmount()

    // Unresolved: a stalled read is not a project count of zero.
    const stalled = renderPage([], {}, undefined, true, { loading: true })
    expect(screen.getByText('Loading projects…')).toBeTruthy()
    expect(screen.queryByText('0')).toBeNull()
    stalled.unmount()

    // Failed: the count is unknown, so it is not stated either.
    renderPage([], {}, undefined, true, {
      error: 'The project list didn’t answer within 15 s.',
    })
    expect(screen.queryByText('0')).toBeNull()
  })

  it('states the read failure and offers a retry', () => {
    const onRetry = vi.fn()
    renderPage([], {}, undefined, true, {
      error: 'The project list didn’t answer within 15 s.',
      onRetry,
    })
    expect(screen.getByRole('alert').textContent).toMatch(
      /didn’t answer within 15 s/,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('says why the header New project cannot be used', () => {
    const loading = renderPage([], {}, undefined, true, { loading: true })
    expect(
      screen.getByRole('button', { name: 'New project' }).getAttribute('title'),
    ).toMatch(/waiting for the project list to load/i)
    loading.unmount()

    renderPage([row()], {}, undefined, false)
    expect(
      screen.getByRole('button', { name: 'New project' }).getAttribute('title'),
    ).toMatch(/role can’t create projects/i)
  })

  it('disables the empty-state New project and says why when the role cannot create', () => {
    renderPage([], {}, undefined, false)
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

  it('opens the create dialog from New project even when the search update never lands', () => {
    // The click's client navigation can be superseded while the page is still
    // loading: the URL ends up carrying ?new=true while the page's own search
    // never does, which used to leave the button looking dead. The intent is
    // recorded where the click happened, so the dialog opens either way.
    const setSearch = vi.fn()
    renderPage([row()], {}, undefined, true, {}, setSearch)

    fireEvent.click(screen.getByRole('button', { name: 'New project' }))

    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByLabelText('Name')).toBeTruthy()
    expect(setSearch).toHaveBeenCalledWith({ new: true })
  })

  it('opens the create dialog from the ?new=true URL the shell link carries', async () => {
    const setSearch = vi.fn()
    renderPage([row()], { new: true }, undefined, true, {}, setSearch)

    expect(screen.getByRole('dialog')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    // The dialog leaves once its closing animation has run.
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(setSearch).toHaveBeenCalledWith({ new: undefined })
  })

  it('states why a create intent from the URL cannot open the dialog', () => {
    const setSearch = vi.fn()
    renderPage([row()], { new: true }, undefined, false, {}, setSearch)

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringMatching(/role can’t create projects/i),
      expect.objectContaining({
        description: expect.stringMatching(/ask an admin/i),
      }),
    )
    expect(setSearch).toHaveBeenCalledWith({ new: undefined })
  })

  it('archives the selected projects only after the confirmation', async () => {
    dataClient.list.mockResolvedValueOnce([{ role: 'owner' }])
    renderPage(
      [row(), row({ id: 'PRJ-0100', name: 'Second project' })],
      {},
      'me',
    )

    // No tick boxes show until a row is ticked; Ctrl-click ticks the first,
    // once the signed-in person's role has loaded.
    await waitFor(() => expect(dataClient.list).toHaveBeenCalled())
    await act(async () => {})
    await waitFor(() =>
      expect(document.querySelector('tbody tr[data-index]')).not.toBeNull(),
    )
    const firstRow = document.querySelector('tbody tr[data-index]')

    if (!firstRow) throw new Error('no row')
    fireEvent.click(firstRow, { ctrlKey: true })

    fireEvent.click(screen.getByRole('button', { name: 'Archive 1' }))
    // Destructive, so the RPC waits for the confirmation.
    expect(dataClient.rpc).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Archive 1 project' }))
    await waitFor(() =>
      expect(dataClient.rpc).toHaveBeenCalledWith('archive_project', {
        p_project_id: '00000000-0000-4000-8000-000000000320',
      }),
    )
  })
})

describe('projects header reflows at 400 % zoom (QA4-zoom-projects)', () => {
  // A 1440 px window at 400 % zoom leaves the project column 312 px wide. The
  // title row (title, count, "New project") and the phone tab row (three tabs
  // plus "More") are both wider than that on one line: "More" ended 18 px past
  // the viewport and the document scrolled sideways (WCAG 1.4.10). Both rows
  // wrap instead.
  it('wraps the title row and the phone tab row', () => {
    renderPage([row()])

    const titleRow = screen.getByText('Projects', {
      selector: 'h1',
    }).parentElement

    expect(titleRow).not.toBeNull()
    expect(titleRow!.className).toContain('max-md:flex-wrap')

    const tabRows = screen
      .getAllByRole('navigation', { name: 'Project views' })
      .map((nav) => nav.parentElement)

    expect(tabRows).toHaveLength(2)
    // The phone row (the one carrying the "More" menu) wraps; the desktop row
    // scrolls inside its own strip.
    const phoneRow = tabRows.find((el) => el!.className.includes('lg:hidden'))
    expect(phoneRow).toBeDefined()
    expect(phoneRow!.className).toContain('flex-wrap')
  })
})
