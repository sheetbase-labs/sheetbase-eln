import { useSectionListShown } from '#/lib/use-section-list-shown'
import { useWithoutHeld } from '#/lib/background-tasks/hold'
import { useCallback, useMemo, useState } from 'react'
import { MakeReportButton } from '#/components/reports/new-report-dialog'
import { EmptyState } from '#/components/ui/empty-state'
import { ListLoadError } from '#/components/ui/list-load-error'
import { listFailed } from '#/lib/list-failed'
import { TableSkeleton } from '#/components/ui/page-skeleton'
import { useScrollLoad } from '#/lib/use-scroll-load'
import { z } from 'zod'
import { ObjectLink } from '#/components/ui/object-link'
import { useQueryClient } from '@tanstack/react-query'
import {
  Link,
  Outlet,
  createFileRoute,
  redirect,
  useNavigate,
} from '@tanstack/react-router'

import { Button } from '#/components/ui/button'
import {
  openBesideOnAlt,
  requestOpenBeside,
  useWorkspaceNavigation,
} from '#/components/workspace/workspace-navigation'
import {
  NO_PROJECT_ACCESS_BODY,
  noProjectAccessTitle,
  useHasProjectAccess,
} from '#/components/projects/project-access'
import { Person } from '#/components/ui/person'
import { DueChip } from '#/components/ui/due-chip'
import { RowAction, RowHoverActions } from '#/components/ui/row-hover-actions'
import { toast } from '#/components/ui/toast'
import { Dot, Status } from '#/components/ui/status'
import { GroupMenu, SortMenu } from '#/components/inventory/list-arrange'
import { RecordBoard } from '#/components/inventory/record-board'
import type { BoardCard } from '#/components/inventory/record-board'
import { LayoutSwitch, useListLayout } from '#/components/inventory/list-layout'
import type { ListLayout } from '#/components/inventory/list-layout'
import { withReopen } from '#/lib/return-to'
import { RegistryGrid, bandRow } from '#/components/inventory/registry-grid'
import { useBulkSelection } from '#/components/inventory/bulk-selection'
import { useListView } from '#/lib/list-views'
import { RecordBulkBar } from '#/components/inventory/record-bulk-bar'
import type {
  RegistryColumn,
  RegistryRow,
} from '#/components/inventory/registry-grid'
import { FilterMenu } from '#/components/ui/filter-menu'
import { filterSearch, filterToPostgrest } from '#/lib/list-filter'
import type { FilterParam } from '#/lib/search-filter'
import type { ListFilter } from '#/components/inventory/list-filter'
import { useListFilter } from '#/components/inventory/use-list-filter'
import { useExperimentFilterFields } from '#/components/experiments/experiment-filter-fields'
import { Tabs } from '#/components/ui/tabs'
import {
  ListFooter,
  ListHeader,
  ListToolbar,
  ReadOnlyNote,
  hiddenCount,
} from '#/components/inventory/list'
import { MobileList } from '#/components/projects/mobile-list'
import {
  EXPERIMENT_FILTER_COLUMNS,
  EXPERIMENT_LIST_PAGE_SIZE,
  toExperimentListRow,
  useExperimentOpenIssues,
  useExperimentProtocols,
  useExperimentRecords,
  recentSince,
  useExperimentTabCounts,
  useProjectNameMap,
  useWorkspaceMemberNames,
} from '#/components/experiments/experiments-data'
import type {
  ExperimentListRow,
  ExperimentListScope,
  ExperimentTabKey,
} from '#/components/experiments/experiments-data'
import { RepeatingDialog } from '#/components/recurring/repeating-dialog'
import { RepeatExperimentDialog } from '#/components/recurring/repeat-experiment-dialog'
import { now } from '#/lib/clock'
import { formatDate } from '#/lib/format-date'
import { useUserNames } from '#/lib/user-names'
import { signInRedirect } from '#/lib/sign-in-redirect'
import { listNextStep } from '#/components/experiments/list-next-step'
import { t } from '#/copy'
import { hasCapability } from '#/lib/capability'
import { useAddedFieldListColumns } from '#/components/models/added-fields'
import { withAddedColumns } from '#/components/models/added-field-columns'

const tabs = [
  'open',
  'mine',
  'all',
  'inprogress',
  'onhold',
  'inreview',
  'approved',
  'planned',
  'drafts',
  'archived',
] as const satisfies readonly ExperimentTabKey[]

type Tab = (typeof tabs)[number]

const STRIP_TABS = [
  'open',
  'mine',
  'all',
  'archived',
] as const satisfies readonly Tab[]

interface ExperimentsSearch {
  tab?: Tab
  q?: string
  project?: string
  older?: boolean
  filter?: FilterParam
  group?: 'project' | 'owner' | 'status' | 'none'
}

const experimentsSearchText = z.string()

const experimentsProjectParam = z.string().min(1)

const experimentsTabParam = z
  .string()
  .transform((value) => tabs.find((tab) => tab === value))

const experimentsGroupParam = z.enum(['project', 'owner', 'status', 'none'])

const tabLabel: Record<Tab, string> = {
  open: t('projects.experimentsList.tabs.open'),
  all: t('projects.experimentsList.tabs.all'),
  mine: t('projects.experimentsList.tabs.mine'),
  inprogress: t('projects.experimentsList.tabs.inprogress'),
  onhold: t('projects.experimentsList.tabs.onhold'),
  inreview: t('projects.experimentsList.tabs.inreview'),
  approved: t('projects.experimentsList.tabs.approved'),
  planned: t('projects.experimentsList.tabs.planned'),
  drafts: t('projects.experimentsList.tabs.drafts'),
  archived: t('projects.experimentsList.tabs.archived'),
}

const tabEmptyTitle: Record<Tab, string> = {
  open: t('projects.experimentsList.empty.open'),
  all: t('projects.experimentsList.empty.all'),
  mine: t('projects.experimentsList.empty.mine'),
  inprogress: t('projects.experimentsList.empty.inprogress'),
  onhold: t('projects.experimentsList.empty.onhold'),
  inreview: t('projects.experimentsList.empty.inreview'),
  approved: t('projects.experimentsList.empty.approved'),
  planned: t('projects.experimentsList.empty.planned'),
  drafts: t('projects.experimentsList.empty.drafts'),
  archived: t('projects.experimentsList.empty.archived'),
}

export const Route = createFileRoute('/experiments')({
  validateSearch: (search): ExperimentsSearch => ({
    tab: experimentsTabParam.safeParse(search.tab).data,
    q: experimentsSearchText.safeParse(search.q).data,
    project: experimentsProjectParam.safeParse(search.project).data,
    older: search.older === true || search.older === 'true' || undefined,
    ...filterSearch(search.filter),
    group: experimentsGroupParam.safeParse(search.group).data,
  }),
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) {
      throw redirect(signInRedirect(location))
    }

    return { context }
  },
  component: ExperimentsRoute,
})

function ExperimentsRoute() {
  const isIndex = useSectionListShown()

  return isIndex ? <Experiments /> : <Outlet />
}

const EXPERIMENTS_HIDDEN_BY_DEFAULT = ['assignee']

const useExperimentsView = () =>
  useListView('experiments', undefined, EXPERIMENTS_HIDDEN_BY_DEFAULT)

function useNextPageOnScroll(
  hasMore: boolean,
  loading: boolean,
  setLimit: (update: (current: number) => number) => void,
) {
  return useScrollLoad({
    hasMore,
    loading,
    onLoad: () => setLimit((current) => current + EXPERIMENT_LIST_PAGE_SIZE),
  })
}

function useNameMatches(
  q: string,
  projects: Map<string, string> | undefined,
  members: { name: string; userId: string }[] | undefined,
) {
  const matchProjectIds = useMemo(
    () =>
      q
        ? [...(projects ?? new Map<string, string>()).entries()].flatMap(
            ([id, title]) =>
              title.toLowerCase().includes(q.toLowerCase()) ? [id] : [],
          )
        : [],
    [projects, q],
  )

  const matchOwnerIds = useMemo(
    () =>
      q
        ? (members ?? [])
            .filter((m) => m.name.toLowerCase().includes(q.toLowerCase()))
            .map((m) => m.userId)
        : [],
    [members, q],
  )

  return { matchProjectIds, matchOwnerIds }
}

/** Whether the lab has no experiments at all, rather than none that match. */
function hasNoExperiments(
  counts: Array<{ all: number } | undefined>,
  narrowedBy: Array<string | undefined>,
) {
  const loaded = counts.filter((count) => count !== undefined)

  return (
    !narrowedBy.some(Boolean) &&
    loaded.length > 0 &&
    loaded.every((count) => count.all === 0)
  )
}

function Experiments() {
  const { context } = Route.useRouteContext()
  const canWrite = hasCapability(context.workspace?.role, 'record.create')
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const bulk = useBulkSelection()

  const { openExperiment, openBeside } = useExperimentOpeners(navigate)

  const [layout, setLayout] = useListLayout('experiments')
  const chosenTab: Tab = search.tab ?? 'open'

  const tab: Tab =
    layout === 'board' && chosenTab === 'open' ? 'all' : chosenTab

  const [limit, setLimit] = useState(EXPERIMENT_LIST_PAGE_SIZE)
  const [sort, setSort] = useState<'updated' | 'id'>('updated')
  const projects = useProjectNameMap()
  const members = useWorkspaceMemberNames()
  const q = (search.q ?? '').trim()

  const { matchProjectIds, matchOwnerIds } = useNameMatches(
    q,
    projects.data,
    members.data,
  )

  const since = search.older ? undefined : recentSince()
  const filter = useListFilter(useExperimentFilterFields())

  const columnFilter = filterToPostgrest(filter.tree, EXPERIMENT_FILTER_COLUMNS)

  const scope: ExperimentListScope = {
    projectId: search.project,
    since,
    query: q || undefined,
    matchProjectIds,
    matchOwnerIds,
    columnFilter,
  }

  const records = useExperimentRecords(
    context.workspace?.id,
    { ...scope, tab, userId: context.user.id },
    sort,
    limit,
  )

  const tabCounts = useExperimentTabCounts(context.user.id, scope)

  const allTimeCounts = useExperimentTabCounts(
    context.user.id,
    { ...scope, since: undefined },
    !search.older,
  )

  const hidden = useHiddenExperiments({
    userId: context.user.id,
    scope: { projectId: search.project, since },
    searching: Boolean(q || columnFilter),
    tab,
    shown: tabCounts.data?.[tab],
  })

  const openIssues = useExperimentOpenIssues(context.workspace?.id)

  const issueCount = useCallback(
    (recordId: string) => openIssues.data?.get(recordId) ?? 0,
    [openIssues.data],
  )

  const experimentIds = useMemo(
    () => (records.data ?? []).map((r) => r.id),
    [records.data],
  )

  const protocols = useExperimentProtocols(experimentIds)

  const ownerIds = useMemo(
    () =>
      (records.data ?? []).flatMap((r) =>
        r.assignee_user_id
          ? [r.created_by_user_id, r.assignee_user_id]
          : [r.created_by_user_id],
      ),
    [records.data],
  )

  const { userLabel } = useUserNames(ownerIds, {
    id: context.user.id,
    name: context.user.name,
  })

  const ownerNames = useMemo(() => {
    const map = new Map<string, string>()

    for (const id of ownerIds) map.set(id, userLabel(id))

    return map
  }, [ownerIds, userLabel])

  const rows: ExperimentListRow[] = useMemo(
    () =>
      (records.data ?? []).map((r) => {
        const row = toExperimentListRow(
          r,
          projects.data ?? new Map(),
          ownerNames,
        )

        const protocol = protocols.data?.get(r.id)

        return protocol
          ? {
              ...row,
              protocol: protocol.identifier,
              protocolRecordId: protocol.recordId,
              protocolVersion: protocol.version,
            }
          : row
      }),
    [records.data, projects.data, ownerNames, protocols.data],
  )

  const counts = tabCounts.data
  const total = counts?.[tab] ?? rows.length

  const onScrollLoad = useNextPageOnScroll(
    rows.length < total,
    records.isFetching,
    setLimit,
  )

  const hasProjectAccess = useHasProjectAccess()

  const visible = useWithoutHeld(rows, (r) => r.uuid)

  const hiddenOld = search.older
    ? 0
    : Math.max(0, (allTimeCounts.data?.[tab] ?? 0) - total)

  const projectFilterName = projectFilterLabel(
    rows,
    projects.data,
    search.project,
  )

  const group =
    search.group === 'none'
      ? undefined
      : (search.group ?? (tab === 'open' ? 'status' : undefined))

  const setSearch = (patch: Partial<typeof search>) =>
    void navigate({ search: (s) => ({ ...s, ...patch }) })

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <ExperimentsHeader
        canWrite={canWrite}
        workspaceId={context.workspace?.id}
        tab={tab}
        search={search}
        counts={counts}
      />

      <ExperimentsToolbar
        layout={layout}
        onLayout={setLayout}
        filter={filter}
        group={group}
        sort={sort}
        onSort={setSort}
        search={search}
        onSearch={setSearch}
        projectName={projectFilterName}
      />

      <ExperimentsBulkBar
        bulk={bulk}
        workspaceId={context.workspace?.id}
        archived={tab === 'archived'}
        canWrite={canWrite}
      />
      <div
        className="min-h-0 flex-1 overflow-auto border-t border-border max-md:pb-20"
        onScrollCapture={onScrollLoad}
      >
        <ExperimentsBody
          layout={layout}
          failed={listFailed(records)}
          rows={visible}
          group={group}
          bulk={bulk}
          canWrite={canWrite}
          isPending={records.isPending}
          userId={context.user.id}
          issueCount={issueCount}
          openExperiment={openExperiment}
          openBeside={openBeside}
          onSendForReview={(card) =>
            void navigate({
              href: withReopen(`/experiments/${card.id}/notebook`, 'submit'),
            })
          }
        />
        <ExperimentsEmpty
          failed={listFailed(records)}
          onRetry={() => void records.refetch()}
          retrying={records.isFetching}
          isLoading={records.isPending}
          visibleCount={visible.length}
          hasProjectAccess={hasProjectAccess}
          canWrite={canWrite}
          labIsEmpty={hasNoExperiments(
            [tabCounts.data, allTimeCounts.data],
            [columnFilter, search.project],
          )}
          query={q}
          searchQuery={search.q ?? ''}
          tab={tab}
          hiddenOld={hiddenOld}
          onIncludeOlder={() => setSearch({ older: true })}
          onClearSearch={() => setSearch({ q: undefined })}
        />
      </div>
      <ListFooter hidden={hidden} />
    </div>
  )
}

function ExperimentsBulkBar({
  bulk,
  workspaceId = '',
  archived,
  canWrite,
}: {
  bulk: ReturnType<typeof useBulkSelection>
  workspaceId?: string
  archived: boolean
  canWrite: boolean
}) {
  const queryClient = useQueryClient()

  return (
    <RecordBulkBar
      selection={bulk}
      kind="experiment"
      move="project"
      restore={archived}
      canWrite={canWrite}
      extra={
        <MakeReportButton workspaceId={workspaceId} recordIds={bulk.ids} />
      }
      onChanged={() =>
        void queryClient.invalidateQueries({
          queryKey: ['ui-port', 'experiments'],
        })
      }
    />
  )
}

function ExperimentsBody({
  layout,
  failed,
  rows: visible,
  group,
  bulk,
  canWrite,
  isPending,
  userId,
  issueCount,
  openExperiment,
  openBeside,
  onSendForReview,
}: {
  layout: ListLayout
  failed: boolean
  rows: ExperimentListRow[]
  group: 'project' | 'owner' | 'status' | undefined
  bulk: ReturnType<typeof useBulkSelection>
  canWrite: boolean
  isPending: boolean
  userId: string
  issueCount: (recordId: string) => number
  openExperiment: (row: ExperimentListRow, event?: React.MouseEvent) => void
  openBeside: (row: ExperimentListRow, event?: React.MouseEvent) => void
  onSendForReview: (card: BoardCard) => void
}) {
  const groups = groupedRows(visible, group)

  const addedColumns = useAddedFieldListColumns<ExperimentListRow>(
    'experiment',
    'uuid',
  )

  const baseColumns = useMemo<RegistryColumn<ExperimentListRow>[]>(
    () =>
      experimentColumns({
        issueCount,
        openExperiment,
        openBeside,
        userId: userId,
      }),
    [issueCount, openExperiment, openBeside, userId],
  )

  const columns = useMemo(
    () =>
      withColumnWidths(withAddedColumns(baseColumns, addedColumns)).filter(
        (column) => !(group === 'status' && column.id === 'status'),
      ),
    [baseColumns, addedColumns, group],
  )

  const view = useExperimentsView()

  const boardCards = useMemo<BoardCard[]>(
    () =>
      visible.map((e) => ({
        id: e.uuid,
        ref: e.id,
        title: e.title,
        status: e.statusKey,
        detail: e.project,
        person: { id: e.assigneeId ?? e.ownerId, name: e.assignee ?? e.owner },
        locked: e.statusTab === 'archived',
      })),
    [visible],
  )

  const gridRows: RegistryRow<ExperimentListRow>[] = groups.flatMap(
    ([g, list]) =>
      g
        ? [
            bandRow(
              g,
              list.length,
              undefined,

              group === 'status' && list[0] ? (
                <Dot tone={list[0].status.tone} />
              ) : undefined,
            ),
            ...list,
          ]
        : list,
  )

  if (failed) return null

  if (layout === 'board')
    return (
      <RecordBoard
        kind="experiment"
        cards={boardCards}
        canWrite={canWrite}
        isLoading={isPending}
        onSendForReview={onSendForReview}
      />
    )

  return (
    <>
      <MobileList
        className="md:hidden"
        label={t('projects.experimentsList.title')}
        rows={visible.map((e) => ({
          key: e.uuid,
          title: e.title,
          meta: (
            <>
              <span className="mono">{e.id}</span> · {e.project}
              {e.protocolRecordId ? <> · {e.protocol}</> : null}
            </>
          ),
          status: e.status,
          link: { to: '/experiments/$expId', params: { expId: e.uuid } },
        }))}
      />
      {isPending || visible.length > 0 ? (
        <RegistryGrid
          phoneRows={false}
          className="max-md:hidden"
          label={t('projects.experimentsList.title')}
          view={view}
          {...GRID_BEHAVIOUR}
          rows={gridRows}
          columns={columns}
          getRowId={(e) => e.uuid}
          bulk={bulk}
          rowLabel={(e) => e.id}
          onRowClick={(e) => openExperiment(e)}
          isLoading={isPending}
        />
      ) : null}
    </>
  )
}

function useHiddenExperiments({
  userId,
  scope,
  searching,
  tab,
  shown,
}: {
  userId: string
  scope: ExperimentListScope
  searching: boolean
  tab: Tab
  shown: number | undefined
}) {
  const unfiltered = useExperimentTabCounts(userId, scope, searching)

  if (!searching || shown == null) return 0

  return hiddenCount(unfiltered.data?.[tab], shown)
}

function ExperimentsToolbar({
  layout,
  onLayout,
  filter,
  group,
  sort,
  onSort,
  search,
  onSearch,
  projectName,
}: {
  layout: ListLayout
  onLayout: (layout: ListLayout) => void
  filter: ListFilter
  group: 'project' | 'owner' | 'status' | undefined
  sort: 'updated' | 'id'
  onSort: (sort: 'updated' | 'id') => void
  search: ExperimentsSearch
  onSearch: (patch: Partial<ExperimentsSearch>) => void
  projectName: string | undefined
}) {
  return (
    <ListToolbar
      q={search.q}
      label={t('projects.experimentsList.search')}
      placeholder={t('projects.experimentsList.search')}
      onSearch={(q) => onSearch({ q: q.trim() || undefined })}
      filter={filter}
      layout={<LayoutSwitch value={layout} onChange={onLayout} />}
    >
      <SortMenu
        options={[
          {
            value: 'updated',
            label: t('projects.experimentsList.sortUpdated'),
          },
          { value: 'id', label: t('projects.experimentsList.sortId') },
        ]}
        value={sort}
        onChange={(next) => onSort(next === 'id' ? 'id' : 'updated')}
      />
      {layout === 'board' ? null : (
        <GroupMenu
          options={(['status', 'project', 'owner'] as const).map((value) => ({
            value,
            label: t(`projects.experimentsList.columns.${value}`),
          }))}
          value={group}
          onChange={(next) =>
            onSearch({
              group:
                next === 'status' || next === 'project' || next === 'owner'
                  ? next
                  : 'none',
            })
          }
        />
      )}
      {projectName ? (
        <Button
          variant="quiet"
          icon="x"
          aria-label={t('projects.experimentsList.clearProject')}
          onClick={() => onSearch({ project: undefined })}
        >
          {t('projects.experimentsList.projectFilter', { name: projectName })}
        </Button>
      ) : null}
      <FilterMenu
        label={t('projects.experimentsList.columns.updated')}
        phoneIcon="calendar"
        value={search.older ? undefined : '30d'}
        anyLabel={t('projects.experimentsList.anyTime').toLowerCase()}
        options={[
          { value: '30d', label: t('projects.experimentsList.last30') },
        ]}
        onChange={(v) => onSearch({ older: v ? undefined : true })}
      />
    </ListToolbar>
  )
}

function emptyWords({
  noAccess,
  query,
  searchQuery,
  nothingYet,
  hiddenOld,
  tab,
}: {
  noAccess: boolean
  query: string
  searchQuery: string
  nothingYet: boolean
  hiddenOld: number
  tab: Tab
}) {
  if (noAccess)
    return {
      title: noProjectAccessTitle('experiments'),
      description: NO_PROJECT_ACCESS_BODY,
    }

  if (nothingYet)
    return {
      title: t('projects.experimentsList.empty.none'),
      description: t('projects.experimentsList.empty.noneBody'),
    }

  const searched = query ? t('projects.experimentsList.searched') : undefined

  return {
    title: query
      ? t('projects.experimentsList.noMatch', { query: searchQuery })
      : tabEmptyTitle[tab],
    description: hiddenOld
      ? t('projects.experimentsList.hiddenOld', { count: hiddenOld })
      : searched,
  }
}

function ExperimentsEmpty({
  failed,
  onRetry,
  retrying,
  isLoading,
  visibleCount,
  hasProjectAccess,
  canWrite,
  labIsEmpty,
  query,
  searchQuery,
  tab,
  hiddenOld,
  onIncludeOlder,
  onClearSearch,
}: {
  failed: boolean
  onRetry: () => void
  retrying: boolean
  isLoading: boolean
  visibleCount: number
  hasProjectAccess: boolean | undefined
  canWrite: boolean
  labIsEmpty: boolean
  query: string
  searchQuery: string
  tab: Tab
  hiddenOld: number
  onIncludeOlder: () => void
  onClearSearch: () => void
}) {
  if (isLoading)
    return <TableSkeleton columns={2} rows={8} className="md:hidden" />

  if (failed)
    return (
      <ListLoadError
        list={t('projects.experimentsList.title').toLowerCase()}
        onRetry={onRetry}
        retrying={retrying}
      />
    )

  if (visibleCount > 0) return null

  const noAccess = hasProjectAccess === false
  const nothingYet = !noAccess && !query && !hiddenOld && labIsEmpty

  return (
    <div role="status" className="px-4 md:px-6">
      <EmptyState
        icon={query ? 'search' : 'flask'}
        {...emptyWords({
          noAccess,
          query,
          searchQuery,
          nothingYet,
          hiddenOld,
          tab,
        })}
      >
        {hiddenOld ? (
          <Button onClick={onIncludeOlder}>
            {t('projects.experimentsList.includeOlder', { count: hiddenOld })}
          </Button>
        ) : null}
        {query ? (
          <Button onClick={onClearSearch}>
            {t('projects.experimentsList.clearSearch')}
          </Button>
        ) : null}
        {nothingYet && canWrite ? (
          <Button
            variant="primary"
            icon="plus"
            nativeButton={false}
            render={<Link to="/experiments/new" />}
          >
            {t('projects.experimentsList.new')}
          </Button>
        ) : null}
      </EmptyState>
    </div>
  )
}

const GRID_BEHAVIOUR = {
  sortable: false,
  selectable: false,
  stableWidths: true,
} as const

function useExperimentOpeners(
  navigate: (options: {
    to: '/experiments/$expId'
    params: { expId: string }
  }) => Promise<void>,
) {
  const workspace = useWorkspaceNavigation()

  const openExperiment = useCallback(
    (row: ExperimentListRow, event?: React.MouseEvent) => {
      const href = `/experiments/${encodeURIComponent(row.uuid)}`

      if (openBesideOnAlt(workspace, href, event, row.title)) return

      if (!event)
        void navigate({
          to: '/experiments/$expId',
          params: { expId: row.uuid },
        })
    },
    [workspace, navigate],
  )

  const openBeside = useCallback(
    (row: ExperimentListRow) => {
      const href = `/experiments/${encodeURIComponent(row.uuid)}`

      if (workspace) workspace.open(href, { beside: true, title: row.title })
      else requestOpenBeside(href, row.title)
    },
    [workspace],
  )

  return { openExperiment, openBeside }
}

const COLUMN_WIDTHS = new Map<string, number>([
  ['identifier', 100],
  ['title', 300],
  ['project', 220],
  ['owner', 128],
  ['assignee', 128],
  ['status', 120],
  ['next', 170],
  ['due', 128],
  ['created', 90],
  ['updated', 90],
])

function withColumnWidths(
  columns: RegistryColumn<ExperimentListRow>[],
): RegistryColumn<ExperimentListRow>[] {
  return columns.map((column) => ({
    ...column,
    size: COLUMN_WIDTHS.get(column.id ?? '') ?? 130,
  }))
}

function yourNextStep(row: ExperimentListRow, userId: string): string {
  const next = listNextStep(row, userId)

  return next?.yours ? next.label : ''
}

function experimentColumns({
  issueCount,
  openExperiment,
  openBeside,
  userId,
}: {
  issueCount: (recordId: string) => number
  openExperiment: (row: ExperimentListRow, event?: React.MouseEvent) => void
  openBeside: (row: ExperimentListRow) => void
  userId: string
}): RegistryColumn<ExperimentListRow>[] {
  return [
    {
      id: 'identifier',
      header: t('projects.experimentsList.columns.id'),
      accessorFn: (e) => e.id,
      enableHiding: false,
      meta: { cellClassName: 'mono' },
      cell: ({ row }) => (
        <ObjectLink kind="experiment" identifier={row.original.id} />
      ),
    },
    {
      id: 'title',
      header: t('projects.experimentsList.columns.experiment'),
      accessorFn: (e) => e.title,
      enableHiding: false,
      cell: ({ row }) => (
        <RowHoverActions
          actions={
            <>
              <RowAction
                icon="externalLink"
                label={t('common.rowActions.openBeside')}
                onClick={() => openBeside(row.original)}
              />
              <RowAction
                icon="link"
                label={t('common.rowActions.copyLink')}
                onClick={() => copyLink(row.original)}
              />
            </>
          }
        >
          <Link
            to="/experiments/$expId"
            params={{ expId: row.original.uuid }}
            title={row.original.title}
            className="block truncate text-fg hover:text-link"
            onClick={(event) => {
              event.stopPropagation()
              openExperiment(row.original, event)
            }}
          >
            {row.original.title}
          </Link>
          {issueCount(row.original.uuid) > 0 ? (
            <span className="block text-label text-warning-text">
              {t('projects.experimentsList.openIssues', {
                count: issueCount(row.original.uuid),
              })}
            </span>
          ) : null}
        </RowHoverActions>
      ),
    },
    {
      id: 'status',
      header: t('projects.experimentsList.columns.status'),
      accessorFn: (e) => e.status.label,
      cell: ({ row }) => (
        <Status tone={row.original.status.tone}>
          {row.original.status.label}
        </Status>
      ),
    },
    {
      id: 'next',
      header: t('projects.experimentsList.columns.nextStep'),
      meta: { hideWhenUniform: true },
      accessorFn: (e) => yourNextStep(e, userId),
      cell: ({ row }) => {
        const label = yourNextStep(row.original, userId)

        if (!label) return <span className="text-fg-muted">—</span>

        return <span className="font-medium text-fg">{label}</span>
      },
    },
    {
      id: 'due',
      header: t('projects.experimentsList.columns.due'),
      meta: { hideWhenUniform: true },
      accessorFn: (e) => e.plannedEnd ?? '',
      cell: ({ row }) => {
        const due = row.original.plannedEnd

        if (!due) return <span className="text-fg-muted">—</span>

        return (
          <DueChip
            due={due}
            now={now()}
            done={
              row.original.statusTab === 'approved' ||
              row.original.statusTab === 'archived'
            }
          />
        )
      },
    },
    {
      id: 'project',
      header: t('projects.experimentsList.columns.project'),
      accessorFn: (e) => e.project,
      cell: ({ row }) =>
        row.original.projectId ? (
          <Link
            to="/projects/$projectId"
            params={{ projectId: row.original.projectId }}
            title={row.original.project}
            className="block truncate text-fg hover:text-link"
            onClick={(event) => event.stopPropagation()}
          >
            {row.original.project}
          </Link>
        ) : (
          <span className="text-fg-muted">—</span>
        ),
    },
    {
      id: 'owner',
      header: t('projects.experimentsList.columns.owner'),
      meta: { hideWhenUniform: true },
      accessorFn: (e) => e.owner,
      cell: ({ row }) => (
        <Person name={row.original.owner} userId={row.original.ownerId} />
      ),
    },
    {
      id: 'assignee',
      header: t('projects.experimentsList.columns.assignee'),
      meta: { hideWhenUniform: true },
      accessorFn: (e) => e.assignee ?? undefined,
      cell: ({ row }) =>
        row.original.assignee ? (
          <Person
            name={row.original.assignee}
            userId={row.original.assigneeId}
          />
        ) : (
          <span className="text-fg-muted">—</span>
        ),
    },
    {
      id: 'updated',
      header: t('projects.experimentsList.columns.updated'),
      accessorFn: (e) => e.updatedAt,
      meta: {
        headerClassName: 'text-right',
        cellClassName: 'text-right',
        hideWhenUniform: (e) => formatDate(e.updatedAt),
      },
      cell: ({ row }) => (
        <span className="text-fg-muted">
          {formatDate(row.original.updatedAt)}
        </span>
      ),
    },
  ]
}

const experimentHref = (row: ExperimentListRow) =>
  `/experiments/${encodeURIComponent(row.uuid)}`

function copyLink(row: ExperimentListRow) {
  void navigator.clipboard
    .writeText(new URL(experimentHref(row), location.origin).href)
    .then(() => toast.success(t('common.rowActions.copied')))
    .catch(() => undefined)
}

function ExperimentsHeader({
  canWrite,
  workspaceId,
  tab,
  search,
  counts,
}: {
  canWrite: boolean
  workspaceId: string | undefined
  tab: Tab
  search: ExperimentsSearch
  counts: Record<Tab, number> | undefined
}) {
  return (
    <ListHeader
      title={t('projects.experimentsList.title')}
      actions={
        canWrite ? (
          <>
            <RepeatingDialog
              kind="experiment"
              workspaceId={workspaceId}
              actions={<RepeatExperimentDialog workspaceId={workspaceId} />}
            />
          </>
        ) : (
          <ReadOnlyNote>
            {t('common.readOnly.cannotAdd', {
              things: t('common.readOnly.things.experiments'),
            })}
          </ReadOnlyNote>
        )
      }
      tabs={
        <Tabs
          mode="url"
          value={tab}
          label={t('projects.experimentsList.views')}
          phoneKeep={3}
          items={(STRIP_TABS.some((name) => name === tab)
            ? STRIP_TABS
            : [...STRIP_TABS, tab]
          ).map((name) => ({
            key: name,
            label: tabLabel[name],
            count: !counts ? undefined : counts[name],
            link: {
              to: '/experiments',
              search: { ...search, tab: name === 'open' ? undefined : name },
            },
          }))}
        />
      }
    />
  )
}

function projectFilterLabel(
  rows: readonly ExperimentListRow[],
  projects: ReadonlyMap<string, string> | undefined,
  projectId: string | undefined,
): string | undefined {
  if (!projectId) return undefined

  return (
    rows.find((r) => r.projectId === projectId)?.project ??
    projects?.get(projectId) ??
    t('projects.experimentsList.selected')
  )
}

const STATUS_BAND_ORDER = [
  t('projects.experimentsData.inReview'),
  t('projects.experimentsData.returned'),
  t('projects.experimentsData.inProgress'),
  t('projects.experimentsData.onHold'),
  t('projects.experimentsData.planned'),
  t('projects.experimentsData.draft'),
]

function bandKey(
  row: ExperimentListRow,
  group: 'project' | 'owner' | 'status',
): string {
  if (group === 'project') return row.project

  if (group === 'owner') return row.owner

  return row.status.label
}

function groupedRows(
  visible: readonly ExperimentListRow[],
  group: 'project' | 'owner' | 'status' | undefined,
): [string | null, ExperimentListRow[]][] {
  if (!group) return [[null, [...visible]]]

  const keys = [...new Set(visible.map((r) => bandKey(r, group)))]

  if (group === 'status') {
    const rank = (key: string) => {
      const at = STATUS_BAND_ORDER.indexOf(key)

      return at === -1 ? STATUS_BAND_ORDER.length : at
    }

    keys.sort((a, b) => rank(a) - rank(b))
  }

  return keys.map((key) => [
    key,
    visible.filter((r) => bandKey(r, group) === key),
  ])
}
