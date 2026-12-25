import { SearchableSelect } from '#/components/record-picker/searchable-select'
import { Person } from '#/components/ui/person'
import { useMemo, useState } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { z } from 'zod'

import { Button } from '#/components/ui/button'
import { LoadMore } from '#/components/ui/load-more'
import { Notice } from '#/components/ui/alert'
import { toast } from '#/components/ui/sonner'
import { Input, Field } from '#/components/ui/input'
import { DateField } from '#/components/ui/date-field'
import { Muted } from '#/components/ui/layout'
import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { SettingsHeader } from '#/components/settings/settings-page'
import {
  AuditIntegrityLine,
  CheckNowButton,
  RetentionDialog,
} from '#/components/settings/audit-retention'
import { TimestampsDialog } from '#/components/settings/audit-timestamps'
import { adminQueryKeys, fetchWorkspaceMembers } from '#/lib/workspace-admin'
import { canManageSettings } from '#/lib/settings-access'
import { useUserNames } from '#/lib/user-names'
import {
  ACTION_LABELS,
  auditHistoryQueryKeys,
  fetchAllAuditEvents,
  entityLabel,
  fetchAuditEvents,
  formatChangeValue,
  operationLabel,
} from '#/lib/audit-history'
import type { AuditEventWire } from '#/lib/audit-history'
import { createDataClient } from '#/lib/data-client'
import { formatDate } from '#/lib/format-date'
import { downloadTextFile } from '#/lib/download'
import { parseSearchDay } from '#/lib/search'
import { auditFilterFromSearch } from '#/lib/audit-filter'
import type { AuditSearch } from '#/lib/audit-filter'
import { useScrollLoad } from '#/lib/use-scroll-load'
import { useSettledValue } from '#/lib/settled-value'
import { t } from '#/copy'
import { Toolbar } from '#/components/ui/toolbar'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '#/components/ui/popover'
import { usePhone } from '#/lib/use-phone'
import { cn } from '#/lib/utils'

export const Route = createFileRoute('/settings/workspace/audit')({
  validateSearch: (search): AuditSearch => ({
    record: z.string().min(1).optional().catch(undefined).parse(search.record),
    from: parseSearchDay(search.from),
    to: parseSearchDay(search.to),
  }),
  component: Audit,
})

const dataClient = createDataClient()

const PAGE_SIZE = 50

const SEARCH_SETTLE_MS = 250

type AuditFilter = Parameters<typeof fetchAuditEvents>[1]

function useAuditEvents(filter: AuditFilter, workspaceId: string) {
  const activity = useInfiniteQuery({
    queryKey: auditHistoryQueryKeys.events(filter),
    enabled: Boolean(workspaceId),
    // SAFETY: The first page has no cursor; getNextPageParam supplies only numeric sequence cursors.
    initialPageParam: undefined as number | undefined,
    queryFn: ({ pageParam }) =>
      fetchAuditEvents(dataClient, {
        ...filter,
        limit: PAGE_SIZE,
        beforeSequence: pageParam,
      }),
    getNextPageParam: (lastPage) =>
      lastPage.hasMore ? (lastPage.nextCursor ?? undefined) : undefined,
  })

  const rows = useMemo(
    () => activity.data?.pages.flatMap((page) => page.events) ?? [],
    [activity.data],
  )

  return { activity, rows }
}

function useAuditExport(filter: AuditFilter) {
  const [exporting, setExporting] = useState(false)

  const exportCsv = async () => {
    setExporting(true)

    try {
      const events = await fetchAllAuditEvents(dataClient, filter)
      downloadTextFile('audit-log.csv', buildAuditCsv(events), 'text/csv')
      toast(t('settings.audit.auditLogCsvToast'), {
        description: t('settings.audit.exportedEntries', {
          count: events.length,
        }),
      })
    } catch (error) {
      toast.error(t('settings.audit.couldExportAuditToast'), {
        description:
          error instanceof Error
            ? error.message
            : t('settings.audit.browserBlockedDownload'),
      })
    } finally {
      setExporting(false)
    }
  }

  return { exporting, exportCsv }
}

type AuditActivity = ReturnType<typeof useAuditEvents>['activity']

function AuditActions({
  workspaceId,
  canManage,
  exporting,
  canExport,
  onRetention,
  onTimestamps,
  onExport,
}: {
  workspaceId: string
  canManage: boolean
  exporting: boolean
  canExport: boolean
  onRetention: () => void
  onTimestamps: () => void
  onExport: () => void
}) {
  return (
    <>
      <Button onClick={onRetention}>
        {t('settings.audit.retentionPolicy')}
      </Button>
      <Button onClick={onTimestamps}>{t('settings.timestamps.button')}</Button>
      {canManage ? <CheckNowButton workspaceId={workspaceId} /> : null}
      <Button disabled={exporting || !canExport} onClick={onExport}>
        {exporting
          ? t('settings.audit.exporting')
          : t('settings.audit.exportCsvMatches')}
      </Button>
    </>
  )
}

function AuditLogPane({
  activity,
  rows,
  columns,
  onScroll,
}: {
  activity: AuditActivity
  rows: AuditEventWire[]
  columns: RegistryColumn<AuditEventWire>[]
  onScroll: (event: React.UIEvent<HTMLDivElement>) => void
}) {
  return (
    <div
      className="flex min-h-0 flex-1 flex-col max-md:pb-20"
      onScrollCapture={onScroll}
      data-testid="audit-scroll"
    >
      {/* The grid states its own loading case, so it never renders as a
            header-only shell while the log is being read. A failed read keeps
            the notice below instead of claiming no match. */}
      {rows.length === 0 && !activity.isLoading && !activity.isError ? (
        <div className="px-4 py-4 md:px-6">
          <Muted>{t('settings.audit.auditEntriesMatch')}</Muted>
        </div>
      ) : (
        <div className="min-h-0 flex-1">
          <RegistryGrid
            label={t('settings.audit.auditLog')}
            rows={rows}
            columns={columns}
            getRowId={(event) => event.id}
            selectable={false}
            isLoading={activity.isLoading}
            phoneRows
          />
        </div>
      )}
      {rows.length > 0 &&
      (activity.isFetchingNextPage || activity.isFetchNextPageError) ? (
        <div className="border-t border-border-subtle px-4 py-2 text-fg-muted md:px-6">
          <LoadMore
            label={t('settings.audit.olderAuditEntries')}
            hasMore={activity.hasNextPage}
            loading={activity.isFetchingNextPage}
            error={
              activity.isFetchNextPageError
                ? t('settings.audit.olderEntriesCould')
                : undefined
            }
            onLoadMore={() => void activity.fetchNextPage()}
          />
        </div>
      ) : null}
      {activity.isError && rows.length === 0 ? (
        <div className="px-4 py-4 md:px-6">
          <Notice
            tone="bad"
            title={t('settings.audit.auditLogCould')}
            action={
              <Button size="sm" onClick={() => void activity.refetch()}>
                {t('common.actions.tryAgain')}
              </Button>
            }
          >
            {t('settings.audit.logCouldLoaded')}
          </Notice>
        </div>
      ) : null}
    </div>
  )
}

function Audit() {
  const { context } = Route.useRouteContext()
  const urlSearch = Route.useSearch()
  const workspaceId = context.workspace?.id ?? ''

  const [filters, setFilters] = useState({
    operation: '',
    actorUserId: '',
    projectId: '',
  })

  const [retentionOpen, setRetentionOpen] = useState(false)
  const [timestampsOpen, setTimestampsOpen] = useState(false)
  const canManage = canManageSettings(context.workspace, 'audit')

  const {
    value: q,
    setValue: setQ,
    settled: search,
  } = useSettledValue('', SEARCH_SETTLE_MS)

  const filter = useMemo(
    () => ({
      operation: filters.operation || undefined,
      actorUserId: filters.actorUserId || undefined,
      projectId: filters.projectId || undefined,
      search: search.trim() || undefined,
      ...auditFilterFromSearch(urlSearch),
    }),
    [filters, search, urlSearch],
  )

  const { activity, rows } = useAuditEvents(filter, workspaceId)

  const { recordLabel, projectLabel } = useAuditNames(rows, urlSearch.record)

  const operations = useMemo(
    () =>
      [
        ...new Set([
          ...Object.keys(ACTION_LABELS),
          ...rows.map((r) => r.operation),
        ]),
      ].sort(),
    [rows],
  )

  const onScroll = useScrollLoad({
    hasMore: activity.hasNextPage,
    loading: activity.isFetchingNextPage,
    failed: activity.isFetchNextPageError,
    onLoad: () => void activity.fetchNextPage(),
  })

  const { exporting, exportCsv } = useAuditExport(filter)

  const countLabel = auditCountLabel(
    activity.isLoading,
    rows.length,
    activity.hasNextPage,
  )

  const columns = auditColumns({
    search: urlSearch,
    recordLabel,
    projectLabel,
  })

  return (
    <>
      <SettingsHeader
        title={t('settings.audit.title')}
        border={false}
        phoneActions="fold"
        actions={
          <AuditActions
            workspaceId={workspaceId}
            canManage={canManage}
            exporting={exporting}
            canExport={rows.length > 0}
            onRetention={() => setRetentionOpen(true)}
            onTimestamps={() => setTimestampsOpen(true)}
            onExport={() => void exportCsv()}
          />
        }
      >
        {t('settings.audit.projects2')}
        <AuditIntegrityLine workspaceId={workspaceId} />
      </SettingsHeader>
      <AuditFilters
        filters={filters}
        onChange={setFilters}
        operations={operations}
        term={q}
        onTermChange={setQ}
        recordLabel={recordLabel}
        countLabel={countLabel}
      />
      <AuditLogPane
        activity={activity}
        rows={rows}
        columns={columns}
        onScroll={onScroll}
      />
      {timestampsOpen ? (
        <TimestampsDialog
          workspaceId={workspaceId}
          canManage={canManage}
          onClose={() => setTimestampsOpen(false)}
        />
      ) : null}
      {retentionOpen ? (
        <RetentionDialog
          workspaceId={workspaceId}
          canManage={canManage}
          onClose={() => setRetentionOpen(false)}
        />
      ) : null}
    </>
  )
}

function auditCountLabel(loading: boolean, count: number, hasMore: boolean) {
  if (loading) return 'Loading…'

  if (count === 0) return 'No entries'

  return hasMore ? `${count}+ entries` : `${count} entries`
}

function AuditFilters({
  filters,
  onChange,
  operations,
  term,
  onTermChange,
  recordLabel,
  countLabel,
}: {
  filters: { operation: string; actorUserId: string; projectId: string }
  onChange: (filters: {
    operation: string
    actorUserId: string
    projectId: string
  }) => void
  operations: string[]
  term: string
  onTermChange: (term: string) => void
  recordLabel: (id: string) => string
  countLabel: string
}) {
  const { context } = Route.useRouteContext()
  const urlSearch = Route.useSearch()
  const navigate = Route.useNavigate()
  const workspaceId = context.workspace?.id ?? ''
  const phone = usePhone()

  const setUrl = (patch: Partial<AuditSearch>) =>
    void navigate({
      to: '/settings/workspace/audit',
      search: (s) => ({ ...s, ...patch }),
    })

  const members = useQuery({
    queryKey: adminQueryKeys.members(workspaceId),
    queryFn: () => fetchWorkspaceMembers(dataClient, workspaceId),
    enabled: Boolean(workspaceId),
    staleTime: 60_000,
  })

  const memberIds = useMemo(
    () => (members.data ?? []).map((m) => m.userId),
    [members.data],
  )

  const memberNames = useUserNames(memberIds, context.user)

  const projectList = useQuery({
    queryKey: ['audit-project-filter', workspaceId],
    queryFn: () =>
      dataClient.list<{ id: string; title: string }>(
        'projects',
        '?select=id,title&order=title.asc',
      ),
    enabled: Boolean(workspaceId),
    staleTime: 60_000,
  })

  const controls = (
    <>
      <SearchableSelect
        noun="operation"
        aria-label={t('settings.audit.operationAria')}
        size="sm"
        value={filters.operation}
        onValueChange={(value) => onChange({ ...filters, operation: value })}
      >
        <option value="">{t('settings.audit.operations')}</option>
        {operations.map((o) => (
          <option key={o} value={o}>
            {operationLabel(o)}
          </option>
        ))}
      </SearchableSelect>
      <SearchableSelect
        noun="member"
        aria-label={t('settings.audit.actor')}
        size="sm"
        value={filters.actorUserId}
        onValueChange={(value) => onChange({ ...filters, actorUserId: value })}
      >
        <option value="">{t('settings.audit.anyone')}</option>
        {(members.data ?? []).map((m) => (
          <option key={m.userId} value={m.userId}>
            {memberNames.userLabel(m.userId)}
          </option>
        ))}
      </SearchableSelect>
      <SearchableSelect
        noun="project"
        aria-label={t('settings.audit.project')}
        size="sm"
        value={filters.projectId}
        onValueChange={(value) => onChange({ ...filters, projectId: value })}
      >
        <option value="">{t('settings.audit.projects3')}</option>
        {(projectList.data ?? []).map((p) => (
          <option key={p.id} value={p.id}>
            {p.title}
          </option>
        ))}
      </SearchableSelect>
      <span className="flex items-center gap-1.5 text-label text-fg-muted">
        {t('settings.audit.from')}
        <DateField
          size="sm"
          label={t('settings.audit.from')}
          value={urlSearch.from}
          max={urlSearch.to}
          onChange={(day) => setUrl({ from: parseSearchDay(day) })}
        />
      </span>
      <span className="flex items-center gap-1.5 text-label text-fg-muted">
        {t('settings.audit.to')}
        <DateField
          size="sm"
          label={t('settings.audit.to')}
          value={urlSearch.to}
          min={urlSearch.from}
          onChange={(day) => setUrl({ to: parseSearchDay(day) })}
        />
      </span>
    </>
  )

  const set = [
    filters.operation,
    filters.actorUserId,
    filters.projectId,
    urlSearch.from ?? urlSearch.to,
  ].filter(Boolean).length

  return (
    <div role="toolbar">
      <Toolbar className="gap-2 border-border max-md:flex-wrap">
        <Field
          label={
            <span className="sr-only">
              {t('settings.audit.searchAuditLog')}
            </span>
          }
          className="w-[200px] max-md:w-auto max-md:min-w-0 max-md:flex-1"
        >
          <Input
            type="search"
            value={term}
            onChange={(e) => onTermChange(e.target.value)}
            placeholder={t('settings.audit.searchOperationEntityPlaceholder')}
            className="h-[26px] text-label max-md:h-10 max-md:text-body"
          />
        </Field>
        {phone ? null : controls}
        {phone ? (
          <Popover>
            <PopoverTrigger
              render={
                <Button
                  icon="filter"
                  className={cn(set > 0 && 'bg-selection hover:bg-selection')}
                />
              }
            >
              {set > 0
                ? t('settings.audit.filterCount', { count: set })
                : t('settings.audit.filter')}
            </PopoverTrigger>
            <PopoverContent
              aria-label={t('settings.audit.filter')}
              className="flex w-[280px] flex-col items-start gap-3 p-3"
            >
              {controls}
            </PopoverContent>
          </Popover>
        ) : null}
        {urlSearch.record ? (
          <span className="flex items-center gap-1.5 rounded-full border border-border bg-surface-muted px-2 py-0.5 text-label">
            {t('settings.audit.record')}
            <span className="mono">{recordLabel(urlSearch.record)}</span>
            <Button
              size="sm"
              variant="quiet"
              aria-label={t('settings.audit.clearRecordFilterAria')}
              onClick={() => setUrl({ record: undefined })}
            >
              {t('common.actions.clear')}
            </Button>
          </span>
        ) : null}
        <span className="flex-1 max-md:hidden" />
        <span className="num whitespace-nowrap text-label text-fg-muted max-md:hidden">
          {countLabel}
        </span>
      </Toolbar>
    </div>
  )
}

function useAuditNames(rows: AuditEventWire[], record: string | undefined) {
  const recordIds = useMemo(
    () => [
      ...new Set(
        [record, ...rows.map((r) => r.recordId)].filter((id): id is string =>
          Boolean(id),
        ),
      ),
    ],
    [rows, record],
  )

  const projectIds = useMemo(
    () => [...new Set(rows.flatMap((r) => (r.projectId ? [r.projectId] : [])))],
    [rows],
  )

  const names = useQuery({
    queryKey: ['audit-names', recordIds, projectIds],
    enabled: recordIds.length > 0 || projectIds.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const listByIds = async <T,>(
        resource: string,
        ids: string[],
        select: string,
      ): Promise<T[]> => {
        const chunks: string[][] = []

        for (let i = 0; i < ids.length; i += 12)
          chunks.push(ids.slice(i, i + 12))

        return (
          await Promise.all(
            chunks.map((chunk) =>
              dataClient.list<T>(
                resource,
                `?id=in.(${chunk.join(',')})&select=${select}`,
              ),
            ),
          )
        ).flat()
      }

      const [records, projects] = await Promise.all([
        listByIds<{ id: string; identifier: string }>(
          'records',
          recordIds,
          'id,identifier',
        ),
        listByIds<{ id: string; title: string }>(
          'projects',
          projectIds,
          'id,title',
        ),
      ])

      return {
        records: new Map(records.map((r) => [r.id, r.identifier])),
        projects: new Map(projects.map((p) => [p.id, p.title])),
      }
    },
  })

  return {
    recordLabel: (id: string) => names.data?.records.get(id) ?? id.slice(0, 8),
    projectLabel: (id: string) =>
      names.data?.projects.get(id) ?? id.slice(0, 8),
  }
}

function auditColumns({
  search,
  recordLabel,
  projectLabel,
}: {
  search: AuditSearch
  recordLabel: (id: string) => string
  projectLabel: (id: string) => string
}): RegistryColumn<AuditEventWire>[] {
  return [
    {
      id: 'when',
      header: t('settings.audit.when'),
      accessorFn: (r) => r.createdAt,
      cell: ({ row }) => (
        <span className="text-fg-muted" title={row.original.createdAt}>
          {formatDate(row.original.createdAt, { time: true })}
        </span>
      ),
    },
    {
      id: 'what',
      header: t('settings.audit.what'),
      accessorFn: (r) => actionText(r),
      meta: { grow: true },
      cell: ({ row }) => {
        const name = subjectName(row.original)

        return (
          <span className="flex max-w-[32rem] min-w-0 items-baseline gap-1.5">
            <span className="shrink-0">{actionText(row.original)}</span>
            {name ? (
              <span className="truncate text-fg-muted" title={name}>
                {name}
              </span>
            ) : null}
          </span>
        )
      },
    },
    {
      id: 'actor',
      header: t('settings.audit.actor'),
      accessorFn: (r) => actorLabel(r),
      cell: ({ row }) => {
        const r = row.original

        return r.actorUserId && !r.actorCredentialId ? (
          <Person userId={r.actorUserId} name={actorLabel(r)} />
        ) : (
          actorLabel(r)
        )
      },
    },
    {
      id: 'change',
      header: t('settings.audit.change'),
      enableSorting: false,
      accessorFn: (r) => describeChange(r.payload),
      cell: ({ row }) => {
        const text = describeChange(row.original.payload)

        return (
          <span
            className="block max-w-[24rem] truncate text-fg-muted"
            title={text}
          >
            {text ?? '—'}
          </span>
        )
      },
    },
    {
      id: 'reason',
      header: t('settings.audit.reason'),
      enableSorting: false,
      accessorFn: (r) => reasonOf(r.payload),
      cell: ({ row }) => {
        const text = reasonOf(row.original.payload)

        return (
          <span
            className="block max-w-[16rem] truncate text-fg-muted"
            title={text}
          >
            {text ?? '—'}
          </span>
        )
      },
    },
    {
      id: 'record',
      header: t('settings.audit.record'),
      accessorFn: (r) => (r.recordId ? recordLabel(r.recordId) : undefined),
      cell: ({ row }) => {
        const r = row.original

        return r.recordId ? (
          <Link
            to="/settings/workspace/audit"
            search={{ ...search, record: r.recordId }}
            title={t('settings.audit.showOnlyRecord')}
            className="mono text-caption"
          >
            {recordLabel(r.recordId)}
          </Link>
        ) : (
          '—'
        )
      },
    },
    {
      id: 'project',
      header: t('settings.audit.project'),
      accessorFn: (r) => (r.projectId ? projectLabel(r.projectId) : undefined),
      cell: ({ row }) => {
        const r = row.original

        return r.projectId ? (
          <Link
            to="/projects/$projectId"
            params={{ projectId: r.projectId }}
            title={t('settings.audit.openProject')}
          >
            {projectLabel(r.projectId)}
          </Link>
        ) : (
          <span className="text-fg-muted">—</span>
        )
      },
    },
  ]
}

/** What happened, action first: "Created signature", "Enabled plugin". */
function actionText(event: AuditEventWire): string {
  // A plugin's entry says whether it was installed, enabled or removed.
  const said =
    event.entityType === 'extension'
      ? pluginChange.safeParse(event.payload).data?.change
      : undefined

  return `${operationLabel(said ?? event.operation)} ${entityLabel(event.entityType).toLowerCase()}`
}

const pluginChange = z.object({ change: z.string().regex(/^[a-z_]+$/) })

const NAME_KEYS = ['name', 'title', 'label', 'fieldName'] as const

/** The name of what changed, when the entry carries one. */
function subjectName(event: AuditEventWire): string | undefined {
  for (const key of NAME_KEYS) {
    const name = z.string().trim().min(1).safeParse(event.payload[key]).data

    if (name) return name
  }

  const plugin = z.string().safeParse(event.payload.extensionKey).data

  return plugin ? entityLabel(plugin) : undefined
}

function actorLabel(event: AuditEventWire): string {
  if (event.actorCredentialId) return t('settings.audit.apiCredential')

  if (event.actorName) return event.actorName

  if (event.actorUserId) return event.actorUserId.slice(0, 8)

  return 'System'
}

function buildAuditCsv(events: AuditEventWire[]): string {
  const header = [
    'when',
    'sequence',
    'actor',
    'operation',
    'entity',
    'record',
    'project',
  ]

  const lines = events.map((r) =>
    [
      r.createdAt,
      String(r.sequence),
      actorLabel(r),
      r.operation,
      r.entityType,
      r.recordId ?? '',
      r.projectId ?? '',
    ]
      .map((v) => `"${String(v).replace(/"/g, '""')}"`)
      .join(','),
  )

  return [header.join(','), ...lines].join('\n')
}

function describeChange(
  payload: AuditEventWire['payload'],
): string | undefined {
  const parsed = z
    .object({ changes: z.record(z.string(), z.unknown()) })
    .safeParse(payload)

  if (!parsed.success) return undefined

  const changes = parsed.data.changes
  const entries = Object.entries(changes)

  if (entries.length === 0) return undefined
  const [field, raw] = entries[0]

  const pair = z
    .object({ from: z.unknown().optional(), to: z.unknown().optional() })
    .safeParse(raw)

  const from =
    pair.success && pair.data.from != null
      ? formatChangeValue(pair.data.from)
      : '∅'

  const to =
    pair.success && pair.data.to != null ? formatChangeValue(pair.data.to) : '∅'

  const extra = entries.length > 1 ? ` (+${entries.length - 1})` : ''

  return `${field}: ${from} → ${to}${extra}`
}

function reasonOf(payload: AuditEventWire['payload']): string | undefined {
  const parsed = z.object({ reason: z.string() }).safeParse(payload)

  if (parsed.success && parsed.data.reason.trim()) return parsed.data.reason

  return undefined
}
