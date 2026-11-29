import { filterParamSchema } from '#/lib/list-filter'
import type { FilterParam } from '#/lib/search-filter'
import type { ListFilter } from '#/components/inventory/list-filter'
import { useRowFilter } from '#/components/inventory/row-filter'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ObjectLink } from '#/components/ui/object-link'
import {
  Link,
  Outlet,
  createFileRoute,
  redirect,
  useNavigate,
  useRouterState,
} from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'

import { t } from '#/copy'
import { cn } from '#/lib/utils'
import { hasCapability } from '#/lib/capability'
import { Status } from '#/components/ui/status'
import { EmptyState } from '#/components/ui/empty-state'
import { Button } from '#/components/ui/button'
import { Field, Input } from '#/components/ui/input'
import { Notice } from '#/components/ui/alert'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTrigger,
} from '#/components/ui/dialog'
import { Inspector, InspectorSection, Muted } from '#/components/ui/layout'
import {
  ListFooter,
  ListHeader,
  ReadOnlyNote,
  ListToolbar,
  MobileList,
  footerCount,
  sortByName,
} from '#/components/inventory/list'
import type { MobileItem } from '#/components/inventory/list'
import { RegistryGrid, useRowFocus } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { ProjectListFailure } from '#/components/projects/project-list'
import { Tabs } from '#/components/ui/tabs'
import { toast } from '#/components/ui/sonner'
import { PIPELINE_TEMPLATES } from '#/lib/pipelines/templates'
import { Select } from '#/components/ui/select'
import {
  createPipelineDefinition,
  updatePipelineDefinition,
} from '#/lib/pipelines/data'
import { suggestPipelineKey } from '#/lib/pipelines/authoring'
import { notebookDataClient } from '#/lib/notebook-data'
import { useDisplayTimeZone } from '#/lib/display-time-zone'
import {
  pipelineDataQueryKeys,
  runDuration,
  runStatus,
  usePipelineRows,
  useSchedules,
  useWorkspaceMemberNames,
} from '#/components/pipelines/pipelines-data'
import { runScope } from '#/components/pipelines/starts/run-scope'
import { useDatasetNameMap } from '#/components/pipelines/starts/starts-data'
import { scheduleSpecLabel } from '#/routes/pipelines/-schedule-labels'
import { readStoredConfig } from '#/lib/pipelines/step-list'
import { Icon } from '#/components/icons'
import type { PipelineScheduleKind } from '#/lib/pipeline-schedule'
import type { PipelineScheduleWire } from '#/lib/pipelines/types'
import type { PipelineListRow } from '#/components/pipelines/pipelines-data'
import { useOpenRow } from '#/components/workspace/workspace-navigation'
import { useRunLauncher } from '#/components/pipelines/use-run-launcher'
import { signInRedirect } from '#/lib/sign-in-redirect'
import { useListView } from '#/lib/list-views'
import { useListArrange } from '#/components/inventory/list-arrange'
import type { ListArrange } from '#/components/inventory/list-arrange'
import { ownerColumn, updatedColumn } from '#/components/inventory/list-columns'
import { undoToast } from '#/lib/undo-toast'
import { formatListDate } from '#/lib/list-date'
import { now as appNow } from '#/lib/clock'

const tabs = [
  'all',
  'mine',
  'needsattention',
  'scheduled',
  'drafts',
  'archived',
] as const

type PipelineTab = (typeof tabs)[number]

/** The board's decoded URL state. */
type PipelinesSearch = {
  q?: string
  tab?: PipelineTab
  selected?: string
  new?: true
  filter?: FilterParam
}

/** The board's URL state: every member falls back to absent when malformed. */
const pipelinesSearchSchema = z.object({
  new: z
    .union([z.literal(true), z.literal('true')])
    .optional()
    .catch(undefined),
  q: z.string().optional().catch(undefined),
  filter: filterParamSchema,
  selected: z.string().optional().catch(undefined),
  tab: z.enum(tabs).optional().catch(undefined),
})

/** How many pipelines each tab holds, for its count badge. */
const pipelineTabCountsSchema = z.record(z.enum(tabs), z.number())

const tabLabel: Record<PipelineTab, string> = {
  all: t('data.pipelinesList.all'),
  mine: t('data.pipelinesList.mine'),
  needsattention: t('data.pipelinesList.needsAttention'),
  scheduled: t('data.pipelinesList.scheduled'),
  drafts: t('data.pipelinesList.drafts'),
  archived: t('data.pipelinesList.archived'),
}

/** UI port (roadmap-4/ui-app3): the Pipelines board on the AUTO-01/02/03
 * registry. Runs start through api.start_pipeline_run. */
/** When the pane is narrow, the columns that go first are the later ones; the last run stays. */
const KEEP_COLUMNS = ['lastRun'] as const

export const Route = createFileRoute('/pipelines')({
  validateSearch: (search): PipelinesSearch => {
    const parsed = pipelinesSearchSchema.parse(search)

    return {
      new: parsed.new === undefined ? undefined : true,
      q: parsed.q,
      selected: parsed.selected,
      tab: parsed.tab,
      filter: parsed.filter,
    }
  },
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) {
      throw redirect(signInRedirect(location))
    }

    return { context }
  },
  component: PipelinesRoute,
})

function PipelinesRoute() {
  const isIndex = useRouterState({
    select: (state) => state.location.pathname === '/pipelines',
  })

  return isIndex ? <PipelinesList /> : <Outlet />
}

function inTab(
  p: PipelineListRow,
  tab: PipelineTab,
  scheduledIds: Set<string>,
  currentUserId: string,
): boolean {
  // An archived pipeline is out of every working list.
  if (tab === 'archived') return p.lifecycle === 'retired'

  if (p.lifecycle === 'retired') return false

  if (tab === 'all') return true

  if (tab === 'mine') return p.created_by_user_id === currentUserId

  if (tab === 'needsattention')
    return p.lastRun?.status === 'failed' || p.lastRun?.status === 'waiting'

  if (tab === 'scheduled') return scheduledIds.has(p.id)

  return Boolean(p.draft)
}

/** What the list needs beyond a pipeline's own row: its starts, owners and dataset names. */
interface ListContext {
  starts: Map<
    string,
    { kind: PipelineScheduleKind; spec: PipelineScheduleWire['spec'] }[]
  >
  owners: Record<string, string>
  datasetNames: Map<string, string>
}

/** "10:12" for today, "21 Sep" before. */
function shortWhen(iso: string): string {
  return formatListDate(iso, appNow())
}

/** What a run of this pipeline leaves behind: nothing, an addition or a new dataset. */
function keepsText(p: PipelineListRow): string {
  const config = p.current ? readStoredConfig(p.current.configuration) : null
  const output = config?.output

  if (!output) return '—'

  if (output.mode === 'none') return t('data.pipelinesList.keepsNothing')

  return output.mode === 'append'
    ? t('data.pipelinesList.keepsAppend')
    : t('data.pipelinesList.keepsNew')
}

function pipelineColumns(
  openPipeline: ReturnType<typeof useOpenRow<PipelineListRow>>,
  list: ListContext,
): RegistryColumn<PipelineListRow>[] {
  return [
    {
      id: 'key',
      header: 'ID',
      accessorFn: (p) => p.display_id ?? p.key,
      enableHiding: false,
      cell: ({ row }) => (
        <ObjectLink
          kind="pipeline"
          id={row.original.id}
          identifier={row.original.display_id ?? row.original.key}
        />
      ),
    },
    {
      id: 'name',
      header: t('data.pipelinesList.pipeline'),
      accessorFn: (p) => p.name,
      cell: ({ row }) => (
        <Link
          to="/pipelines/$pipelineId"
          params={{ pipelineId: row.original.id }}
          onClick={(event) => openPipeline(row.original, event)}
          className={cn(
            'block min-w-[150px] whitespace-normal',
            row.getIsSelected() && 'font-medium',
          )}
        >
          {row.original.name}
        </Link>
      ),
    },
    {
      id: 'version',
      header: t('data.pipelinesList.version'),
      cell: ({ row }) => (
        <>
          {row.original.current?.lifecycle === 'draft'
            ? t('data.pipelinesList.draftWord')
            : row.original.current
              ? `v${row.original.current.version}`
              : '—'}
          {row.original.draft &&
          row.original.current?.lifecycle === 'published' ? (
            <span className="text-fg-muted">
              {' · '}
              {t('data.pipelinesList.draftVersion', {
                version: row.original.draft.version,
              })}
            </span>
          ) : null}
        </>
      ),
    },
    {
      id: 'startsOn',
      header: t('data.pipelinesList.startsOn'),
      enableSorting: false,
      cell: ({ row }) => {
        const own = list.starts.get(row.original.id) ?? []

        const labels = own.map((s) =>
          scheduleSpecLabel(s.kind, s.spec, list.datasetNames),
        )

        return (
          <span className="inline-flex items-center gap-1.5">
            <Icon
              name={
                own.length === 0
                  ? 'play'
                  : own[0]?.kind === 'event'
                    ? 'database'
                    : 'clock'
              }
              size={12}
              className="shrink-0 text-fg-muted"
            />
            <span className="max-w-[16rem] truncate" title={labels.join(' · ')}>
              {labels.length
                ? labels.join(' · ')
                : t('data.pipelinesList.manual')}
            </span>
          </span>
        )
      },
    },
    {
      id: 'lastRun',
      header: t('data.pipelinesList.lastRun'),
      accessorFn: (p) =>
        p.lastRun
          ? runStatus(p.lastRun.status).label
          : t('data.pipelinesList.neverRun'),
      cell: ({ row }) => {
        const last = row.original.lastRun
        const lastStatus = last ? runStatus(last.status) : null

        return lastStatus && last ? (
          <>
            <Status tone={lastStatus.tone}>{lastStatus.label}</Status>
            <span className="text-fg-muted">
              {' · '}
              {shortWhen(last.started_at)}
            </span>
          </>
        ) : (
          <Status tone="draft">{t('data.pipelinesList.neverRun')}</Status>
        )
      },
    },
    {
      id: 'keeps',
      header: t('data.pipelinesList.keeps'),
      enableSorting: false,
      cell: ({ row }) => keepsText(row.original),
    },
    ownerColumn(
      (p) => p.created_by_user_id,
      new Map(Object.entries(list.owners)),
    ),
    updatedColumn((p) => p.updated_at),
  ]
}

function PipelineInspector({
  sel,
  canManage,
  run,
  archiving,
  onArchive,
}: {
  sel: PipelineListRow
  canManage: boolean
  run: ReturnType<typeof useRunLauncher>
  archiving: boolean
  onArchive: () => void
}) {
  return (
    <Inspector
      aria-label={t('data.pipelinesList.ariaPipelineDetails')}
      className="w-[320px] gap-0 p-0"
    >
      <div className="flex flex-col gap-1 border-b border-border px-4 pb-3 pt-3.5">
        <span className="mono text-fg-muted">
          {sel.display_id ?? sel.key} ·{' '}
          {sel.current
            ? `v${sel.current.version}`
            : t('data.pipelinesList.noVersion')}
        </span>
        <div className="font-heading text-doc font-semibold">{sel.name}</div>
        {sel.description ? (
          <p className="m-0 text-label leading-[18px]">{sel.description}</p>
        ) : null}
        <div className="mt-1.5 flex gap-1.5">
          <Button
            variant="primary"
            size="sm"
            icon="play"
            disabled={
              !sel.current ||
              sel.current.lifecycle !== 'published' ||
              run.pending
            }
            onClick={() =>
              sel.current &&
              run.launch({ pipelineName: sel.name, version: sel.current })
            }
          >
            {t('data.pipelinesList.runNow')}
          </Button>
          <Button
            size="sm"
            nativeButton={false}
            render={
              <Link
                to="/pipelines/$pipelineId"
                params={{ pipelineId: sel.id }}
              />
            }
          >
            {t('common.actions.open')}
          </Button>
          {canManage ? (
            <Button
              size="sm"
              variant="quiet"
              icon={sel.lifecycle === 'retired' ? 'undo' : 'archive'}
              disabled={archiving}
              onClick={onArchive}
            >
              {sel.lifecycle === 'retired'
                ? t('common.actions.restore')
                : t('common.actions.archive')}
            </Button>
          ) : null}
        </div>
        {sel.current?.lifecycle !== 'published' ? (
          <Muted className="mt-1">
            {t('data.pipelinesList.publishVersionStepsEnable')}
          </Muted>
        ) : null}
      </div>
      <div className="flex flex-col gap-4 px-4 py-3.5">
        <InspectorSection title={t('data.pipelinesList.recentRuns')}>
          {sel.recentRuns.length ? (
            <div className="flex flex-col text-label">
              {sel.recentRuns.map((r) => (
                <Link
                  key={r.id}
                  to="/pipelines/$pipelineId/runs/$runId"
                  params={{ pipelineId: sel.id, runId: r.id }}
                  className="grid grid-cols-[1fr_auto] border-b border-border-subtle py-1.5 text-fg no-underline"
                >
                  <span>
                    <Status tone={runStatus(r.status).tone}>
                      {runStatus(r.status).label}
                      {' · '}
                      {t(`data.pipelinesList.runWhen.${r.trigger_kind}`)}
                    </Status>
                  </span>
                  <span className="num text-fg-muted">
                    {shortWhen(r.started_at)} · {runDuration(r)}
                  </span>
                </Link>
              ))}
            </div>
          ) : (
            <Muted>{t('data.pipelinesList.neverRun2')}</Muted>
          )}
        </InspectorSection>
        <AllowedTo sel={sel} />
      </div>
    </Inspector>
  )
}

/** What this pipeline's own identity may touch, read from its saved steps and starts. */
function AllowedTo({ sel }: { sel: PipelineListRow }) {
  const schedules = useSchedules(sel.id)
  const datasetNames = useDatasetNameMap()

  const lines = runScope(
    sel.current?.configuration,
    schedules.data ?? [],
    datasetNames,
  )

  return (
    <InspectorSection title={t('data.pipelinesList.allowedTo')}>
      <div className="flex flex-col text-label leading-[19px]">
        {lines.map((line) => (
          <span key={`${line.icon}:${line.text}`}>{line.text}</span>
        ))}
      </div>
    </InspectorSection>
  )
}

function mobilePipelineItems(visible: PipelineListRow[]): MobileItem[] {
  return visible.map((p) => {
    const lastStatus = p.lastRun ? runStatus(p.lastRun.status) : null

    return {
      key: p.id,
      id: p.display_id ?? p.key,
      title: p.name,
      sub: `${p.current ? `v${p.current.version}` : t('data.pipelinesList.noVersion')} · ${t('data.pipelinesList.runCount', { count: p.runCount })}`,
      status: lastStatus ? (
        <Status tone={lastStatus.tone}>{lastStatus.label}</Status>
      ) : (
        <Status tone="draft">{t('data.pipelinesList.neverRun')}</Status>
      ),
      link: {
        to: '/pipelines/$pipelineId/steps',
        params: { pipelineId: p.id },
      },
    }
  })
}

/** Why the list is empty, and the one action that answers it. */
function PipelinesEmpty({
  q,
  tab,
  rowCount,
  searchTab,
  workspaceId,
}: {
  q: string
  tab: PipelineTab
  rowCount: number
  searchTab?: PipelineTab
  workspaceId: string
}) {
  return (
    <div role="status" className="flex justify-center px-6">
      <EmptyState
        className="w-full py-8"
        title={emptyTitle(q, tab, rowCount)}
        description={emptyDescription(tab, rowCount)}
        action={
          rowCount === 0 && !q ? (
            <NewPipeline workspaceId={workspaceId} />
          ) : q ? (
            <Button
              nativeButton={false}
              render={<Link to="/pipelines" search={{ tab: searchTab }} />}
            >
              {t('data.pipelinesList.clearSearch')}
            </Button>
          ) : undefined
        }
      />
    </div>
  )
}

/** What the empty list says: a search, or the tab it is showing. */
function emptyTitle(q: string, tab: PipelineTab, rowCount: number): string {
  if (q) return t('data.pipelinesList.pipelinesMatch', { q })

  if (tab === 'archived') return t('data.pipelinesList.noArchivedPipelines')

  if (rowCount === 0) return t('data.pipelinesList.noPipelinesYet')

  return t('data.pipelinesList.noPipelinesIn', { tab: tabLabel[tab] })
}

/** Why the tab has nothing, and what would put something in it. */
function emptyDescription(tab: PipelineTab, rowCount: number): string {
  if (tab === 'archived') return t('data.pipelinesList.archivedStayHere')

  if (rowCount === 0) return t('data.pipelinesList.createPipelineAuthorSql')

  return t('data.pipelinesList.searchLooksPipelineKeys')
}

/** The board's heading: what the lists hold, the new-pipeline action and tabs. */
function PipelinesHeader({
  canManage,
  workspaceId,
  autoOpen,
  onAutoOpened,
  tab,
  counts,
  loading,
  failed,
  activeCount,
  searchQ,
  onSearch,
  filter,
  arrange,
}: {
  arrange: ListArrange<PipelineListRow>
  canManage: boolean
  workspaceId: string
  autoOpen: boolean
  onAutoOpened: () => void
  tab: PipelineTab
  counts: Record<PipelineTab, number>
  loading: boolean
  failed: boolean
  activeCount: number
  searchQ?: string
  onSearch: (query: string) => void
  filter: ListFilter
}) {
  return (
    <>
      <ListHeader
        title={t('data.pipelinesList.pipelines')}
        total={loading || failed ? undefined : activeCount}
        actions={
          <>
            <Button
              size="sm"
              nativeButton={false}
              icon="table"
              render={<Link to="/pipelines/parameter-sets" />}
            >
              {t('features.pipelineParameterSets.page.title')}
            </Button>
            <Button
              size="sm"
              nativeButton={false}
              icon="pipeline"
              render={<Link to="/pipelines/agents" />}
            >
              {t('data.pipelinesList.agentOperationsExperimental')}
            </Button>
            {canManage ? (
              <NewPipeline
                workspaceId={workspaceId}
                autoOpen={autoOpen}
                onAutoOpened={onAutoOpened}
              />
            ) : (
              <ReadOnlyNote>
                {t('common.readOnly.cannotAddSteward', {
                  things: t('common.readOnly.things.pipelines'),
                })}
              </ReadOnlyNote>
            )}
          </>
        }
        tabs={
          <Tabs
            mode="url"
            label={t('data.pipelinesList.pipelineLists')}
            keepFilter
            value={tab}
            items={tabs.map((tabId) => ({
              key: tabId,
              label: tabLabel[tabId],
              count: loading ? undefined : counts[tabId],
              link: {
                to: '/pipelines',
                search: {
                  tab: tabId === 'all' ? undefined : tabId,
                  q: searchQ,
                },
              },
            }))}
          />
        }
      />
      <ListToolbar
        q={searchQ}
        label={t('data.pipelinesList.searchPipelines')}
        placeholder={t('data.pipelinesList.searchPipelines')}
        onSearch={onSearch}
        filter={filter}
        arrange={arrange}
      />
    </>
  )
}

function PipelinesList() {
  // Re-render when the person's time zone is applied or changed.
  useDisplayTimeZone()
  const { context } = Route.useRouteContext()
  const canManage = hasCapability(context.workspace?.role, 'pipelines.manage')
  const workspaceId = context.workspace?.id ?? ''
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })

  const dropNewFlag = useCallback(() => {
    void navigate({
      search: (current) => ({ ...current, new: undefined }),
      replace: true,
    })
  }, [navigate])

  const query = usePipelineRows()
  const rows = useMemo(() => query.data ?? [], [query.data])
  const tab: PipelineTab = search.tab ?? 'all'
  const view = useListView('pipelines')
  const currentUserId = context.user.id
  // The selected pipeline lives in the URL (`?selected=`) like the rest of the
  // page's state, so a selection is shareable and survives a refresh. With no
  // selection the inspector falls back to the first visible pipeline.
  const selectedId = search.selected

  const schedules = useQuery({
    queryKey: ['ui-port', 'pipelines', 'scheduled-list'],
    queryFn: () =>
      notebookDataClient.list<{
        definition_id: string
        enabled: boolean
        kind: PipelineScheduleKind
        spec: PipelineScheduleWire['spec']
      }>(
        'pipeline_schedules',
        '?enabled=eq.true&select=definition_id,enabled,kind,spec',
      ),
  })

  const scheduledIds = useMemo<Set<string>>(
    () =>
      new Set(
        (schedules.data ?? []).map(
          (s: { definition_id: string }) => s.definition_id,
        ),
      ),
    [schedules.data],
  )

  const counts = useMemo(
    () =>
      pipelineTabCountsSchema.parse(
        Object.fromEntries(
          tabs.map((tabId) => [
            tabId,
            rows.filter((p) => inTab(p, tabId, scheduledIds, currentUserId))
              .length,
          ]),
        ),
      ),
    [rows, scheduledIds, currentUserId],
  )

  const q = (search.q ?? '').trim().toLowerCase()

  const inTabRows = useMemo(
    () =>
      rows
        .filter((p) => inTab(p, tab, scheduledIds, currentUserId))
        .filter(
          (p) =>
            !q ||
            `${p.display_id ?? ''} ${p.key} ${p.name}`
              .toLowerCase()
              .includes(q),
        ),
    [rows, tab, scheduledIds, currentUserId, q],
  )

  const { filter, rows: filtered } = useRowFilter(inTabRows, rows)

  const visible = sortByName(
    filtered,
    'Name',
    (p) => p.name,
    (p) => p.display_id ?? p.key,
  )

  const sel = visible.find((p) => p.id === selectedId) ?? visible.at(0)
  // The footer claims a selection only when the URL names one that is on screen.
  const selectedRow = visible.find((p) => p.id === selectedId)

  const openPipeline = useOpenRow<PipelineListRow>(
    navigate,
    (row) => `/pipelines/${encodeURIComponent(row.id)}/steps`,
    (row) => row.name,
  )

  const owners = useWorkspaceMemberNames()
  const datasetNames = useDatasetNameMap()

  const starts = useMemo(() => {
    const byPipeline: ListContext['starts'] = new Map()

    for (const s of schedules.data ?? []) {
      const own = byPipeline.get(s.definition_id) ?? []
      own.push({ kind: s.kind, spec: s.spec })
      byPipeline.set(s.definition_id, own)
    }

    return byPipeline
  }, [schedules.data])

  const columns = useMemo(
    () =>
      pipelineColumns(openPipeline, {
        starts,
        owners: owners.data ?? {},
        datasetNames,
      }),
    [openPipeline, starts, owners.data, datasetNames],
  )

  const arrange = useListArrange({ rows: visible, columns, view })

  const { rowSelection, onRowSelectionChange } = useRowFocus(
    sel?.id ?? null,
    (id) =>
      // react-doctor-disable-next-line react-doctor/tanstack-start-no-navigate-in-render -- useRowFocus calls this only from its onRowSelectionChange event callback, never while rendering.
      void navigate({
        to: '/pipelines',
        search: (s) => ({ ...s, selected: id ?? undefined }),
        replace: true,
      }),
  )

  const run = useRunLauncher(
    workspaceId,
    (started) =>
      // react-doctor-disable-next-line react-doctor/tanstack-start-no-navigate-in-render -- useRunLauncher calls this only once a started run answers its mutation, never while rendering.
      void navigate({
        to: '/pipelines/runs/$runId',
        params: { runId: started.id },
      }),
  )

  const queryClient = useQueryClient()

  // Archiving a pipeline retires it: it leaves the working lists and its runs
  // and versions stay. Restoring puts it back; each is the other's Undo.
  const setArchived = useMutation({
    mutationFn: (input: { pipeline: PipelineListRow; archived: boolean }) =>
      updatePipelineDefinition(notebookDataClient, {
        workspaceId,
        definitionId: input.pipeline.id,
        lifecycle: input.archived ? 'retired' : 'active',
      }),
    onSuccess: (_, { pipeline, archived }) => {
      const refresh = () =>
        queryClient.invalidateQueries({ queryKey: pipelineDataQueryKeys.list })

      void refresh()
      undoToast(
        t(
          archived
            ? 'data.pipelinesList.archivedToast'
            : 'data.pipelinesList.restoredToast',
          { name: pipeline.name },
        ),
        () =>
          updatePipelineDefinition(notebookDataClient, {
            workspaceId,
            definitionId: pipeline.id,
            lifecycle: archived ? 'active' : 'retired',
          }),
        () => void refresh(),
      )
    },
    onError: (error) =>
      toast.error(
        error instanceof Error ? error.message : t('common.errors.generic'),
      ),
  })

  return (
    <div className="flex min-w-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <PipelinesHeader
          canManage={canManage}
          workspaceId={workspaceId}
          autoOpen={search.new === true}
          onAutoOpened={dropNewFlag}
          tab={tab}
          counts={counts}
          loading={query.isPending}
          failed={query.isError}
          activeCount={rows.filter((p) => p.lifecycle !== 'retired').length}
          searchQ={search.q}
          filter={filter}
          arrange={arrange}
          onSearch={(next) =>
            void navigate({
              to: '/pipelines',
              search: (s) => ({ ...s, q: next || undefined }),
              replace: true,
            })
          }
        />
        <div className="min-h-0 flex-1 overflow-auto max-md:pb-20">
          {query.isError ? (
            <div className="px-4 py-4">
              <ProjectListFailure
                error={query.error}
                what="pipelines"
                onRetry={() => void query.refetch()}
              />
            </div>
          ) : null}
          {!query.isError && (query.isPending || visible.length > 0) ? (
            <RegistryGrid
              className="max-md:hidden"
              label={t('data.pipelinesList.pipelines')}
              {...arrange.grid}
              columns={columns}
              getRowId={(p) => p.id}
              rowSelection={rowSelection}
              onRowSelectionChange={onRowSelectionChange}
              onRowClick={openPipeline}
              isLoading={query.isPending}
              keepColumns={[...arrange.grid.keepColumns, ...KEEP_COLUMNS]}
            />
          ) : null}
          <MobileList
            label={t('data.pipelinesList.pipelines')}
            items={mobilePipelineItems(visible)}
          />
          {!query.isPending && !query.isError && visible.length === 0 ? (
            <PipelinesEmpty
              q={q}
              tab={tab}
              rowCount={rows.length}
              searchTab={search.tab}
              workspaceId={workspaceId}
            />
          ) : null}
        </div>
        <ListFooter
          loading={query.isPending}
          right={selectedRow ? '1 selected' : undefined}
        >
          {footerCount({
            shown: visible.length,
            total: counts[tab],
            one: 'pipeline',
            tab: tabLabel[tab],
          })}
        </ListFooter>
      </div>

      {sel ? (
        <PipelineInspector
          sel={sel}
          canManage={canManage}
          run={run}
          archiving={setArchived.isPending}
          onArchive={() =>
            setArchived.mutate({
              pipeline: sel,
              archived: sel.lifecycle !== 'retired',
            })
          }
        />
      ) : null}
      {run.dialog}
    </div>
  )
}

/** AUTO-01: register a Pipeline Definition. The new definition has no version
 * yet — its steps editor authors the first one — so creating it lands on the
 * pipeline's own page rather than pretending there is something to run. */
function NewPipeline({
  workspaceId,
  autoOpen = false,
  onAutoOpened,
}: {
  workspaceId: string
  autoOpen?: boolean
  onAutoOpened?: () => void
}) {
  const navigate = useNavigate({ from: Route.fullPath })
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  // The shell's New menu arrives with `?new=true`: open once, then drop the flag.
  useEffect(() => {
    if (!autoOpen) return
    // react-doctor-disable-next-line react-doctor/no-adjust-state-on-prop-change -- `?new=true` is a one-shot command from the shell's New menu, not a mirrored prop: it opens this dialog once on arrival and the flag is then dropped.
    setOpen(true)
    onAutoOpened?.()
  }, [autoOpen, onAutoOpened])
  const [tried, setTried] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)
  const empty = { key: '', name: '', description: '' }
  const [f, setF] = useState(empty)
  // A template to start from, or none for a blank pipeline.
  const [templateId, setTemplateId] = useState('')
  // The key follows the name until someone types their own.
  const keyTouched = useRef(false)

  // The database's own rule for `pipeline_definitions.key`.
  const errors = {
    key: /^[a-z][a-z0-9_]{0,59}$/.test(f.key.trim())
      ? null
      : t('data.pipelinesList.startLowercaseLetterThen'),
    name: f.name.trim() ? null : t('data.pipelinesList.enterNamePeopleSee'),
  }

  const keyError = tried ? errors.key : null
  const nameError = tried ? errors.name : null

  const create = useMutation({
    mutationFn: () =>
      createPipelineDefinition(notebookDataClient, {
        workspaceId,
        key: f.key.trim(),
        name: f.name.trim(),
        description: f.description.trim() || null,
      }),
    onSuccess: (definition) => {
      void queryClient.invalidateQueries({
        queryKey: pipelineDataQueryKeys.list,
      })
      setOpen(false)
      setF(empty)
      setTemplateId('')
      keyTouched.current = false
      setTried(false)
      toast(`${definition.name} created`, {
        description: t('data.pipelinesList.configureFirstDraftSteps'),
      })

      // A template carries into the steps page through its search; the route has
      // not declared it, as the old template dialog did not either.
      const search: object | undefined = templateId
        ? { template: templateId }
        : undefined

      void navigate({
        to: '/pipelines/$pipelineId/steps',
        params: { pipelineId: definition.id },
        // SAFETY: the steps route reads `template` from its search; the route has not declared it.
        search: search as never,
      })
    },
    onError: (error) => {
      const message = error instanceof Error ? error.message : ''
      setServerError(
        /duplicate key/i.test(message)
          ? t('data.pipelinesList.anotherPipelineAlreadyUses')
          : message || t('data.pipelinesList.databaseRefused'),
      )
    },
  })

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)

        if (!next) {
          setF(empty)
          setTemplateId('')
          keyTouched.current = false
          setTried(false)
          setServerError(null)
        }
      }}
    >
      <DialogTrigger render={<Button variant="primary" icon="plus" />}>
        {t('data.pipelinesList.newPipeline')}
      </DialogTrigger>
      <DialogContent className="w-[min(560px,calc(100vw-32px))]">
        <DialogHeader
          title={t('data.pipelinesList.newPipeline')}
          description={t('data.pipelinesList.namePipelineFirstNext')}
        />
        <DialogBody>
          <Field label={t('data.pipelinesList.startFrom')}>
            <Select
              value={templateId}
              onChange={(e) => {
                const next = PIPELINE_TEMPLATES.find(
                  (template) => template.id === e.target.value,
                )

                setTemplateId(next?.id ?? '')

                // A name nobody typed follows the choice, as the key does.
                if (next && !f.name.trim())
                  setF({
                    ...f,
                    name: next.pipelineName,
                    key: keyTouched.current
                      ? f.key
                      : suggestPipelineKey(next.pipelineName),
                  })
              }}
            >
              <option value="">{t('data.pipelinesList.startBlank')}</option>
              {PIPELINE_TEMPLATES.map((template) => (
                <option key={template.id} value={template.id}>
                  {template.title}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label={t('data.pipelinesList.name')}
            required
            error={nameError}
          >
            <Input
              autoFocus
              value={f.name}
              aria-invalid={nameError ? true : undefined}
              onChange={(e) =>
                setF({
                  ...f,
                  name: e.target.value,
                  key: keyTouched.current
                    ? f.key
                    : suggestPipelineKey(e.target.value),
                })
              }
              placeholder={t('data.pipelinesList.placeholderEGPlateReader')}
            />
          </Field>
          <Field
            label={t('data.pipelinesList.key')}
            required
            error={keyError}
            hint={t('data.pipelinesList.suggestedFromNameCannot')}
          >
            <Input
              className="mono"
              value={f.key}
              aria-invalid={keyError ? true : undefined}
              onChange={(e) => {
                setF({ ...f, key: e.target.value })
                keyTouched.current = true
                setServerError(null)
              }}
            />
          </Field>
          <Field
            label={t('data.pipelinesList.description')}
            hint={t('common.states.optional')}
          >
            <Input
              value={f.description}
              onChange={(e) => setF({ ...f, description: e.target.value })}
            />
          </Field>
          {serverError ? <Notice tone="bad">{serverError}</Notice> : null}
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button type="button" />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            disabled={create.isPending}
            onClick={() => {
              setTried(true)

              if (Object.values(errors).some(Boolean)) return
              create.mutate()
            }}
          >
            {create.isPending
              ? t('data.pipelinesList.creating')
              : t('data.pipelinesList.createPipeline')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
