import { t } from '#/copy'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { z } from 'zod'

import type { Tone } from '#/components/ui/status'
import type { StatusCategory } from '#/lib/record-workflows'
import { customWorkflowStatuses } from '#/lib/workflow-words'
import { useWorkflowWordsVersion } from '#/lib/use-workflow-words'
import type { DataClient } from '#/lib/data-client'
import { now } from '#/lib/clock'
import { notebookDataClient } from '#/lib/notebook-data'
import { listByIds } from '#/lib/chunk-ids'
import { containsPattern } from '#/lib/postgrest-contains'
import type { PostgrestColumns } from '#/lib/list-filter'
import {
  fetchWorkspaceMemberIdentities,
  workspaceMemberQueryKeys,
} from '#/components/projects/project-data'
import { toneOf } from '#/lib/status-tone'

export interface ExperimentListRow {
  uuid: string
  id: string
  title: string
  projectId: string | null
  project: string
  ownerId: string
  owner: string

  assignee: string | null
  status: { tone: Tone; label: string }

  statusKey: string

  assigneeId: string | null

  reviewerId: string | null

  plannedEnd: string | null

  statusTab: ExperimentStatusTab | 'archived' | null
  protocol: string
  protocolRecordId: string | null

  protocolVersion: number | null
  created: string
  updated: string

  createdAt: string
  updatedAt: string
  recent: boolean
}

interface ExperimentWire {
  id: string
  project_id: string | null
  identifier: string
  title: string
  status: string
  created_by_user_id: string
  assignee_user_id?: string | null
  reviewer_user_id?: string | null
  planned_end?: string | null
  created_at: string
  updated_at: string
  archived_at?: string | null
}

export type ExperimentTabKey =
  | 'open'
  | 'all'
  | 'mine'
  | 'inprogress'
  | 'onhold'
  | 'inreview'
  | 'approved'
  | 'planned'
  | 'drafts'
  | 'archived'

export type ExperimentStatusTab = Exclude<
  ExperimentTabKey,
  'open' | 'all' | 'mine' | 'archived'
>

interface ExperimentStatusMeta {
  tone: Tone
  label: string
  tab: ExperimentStatusTab
}

export function experimentStatusOptions(): { value: string; label: string }[] {
  const statuses = effectiveStatuses()
  const held = statuses.get('on_hold')?.label

  // `paused` is the old key for On hold; the On hold choice finds both.
  return [...statuses].flatMap(([value, { label }]) =>
    value === 'paused' && label === held ? [] : [{ value, label }],
  )
}

const TAB_FOR_CATEGORY = {
  not_started: 'drafts',
  active: 'inprogress',
  in_review: 'inreview',
  done: 'approved',
  cancelled: 'approved',
} as const satisfies Record<StatusCategory, ExperimentStatusTab>

function effectiveStatuses(): ReadonlyMap<string, ExperimentStatusMeta> {
  const own = customWorkflowStatuses('experiment')

  if (own.length === 0) return STATUS

  return new Map<string, ExperimentStatusMeta>([
    ...STATUS,
    ...own.map((status): [string, ExperimentStatusMeta] => [
      status.key,
      {
        tone: status.tone,
        label: status.label,
        tab: TAB_FOR_CATEGORY[status.category],
      },
    ]),
  ])
}

const STATUS = new Map<string, ExperimentStatusMeta>(
  Object.entries({
    draft: {
      tone: toneOf('draft'),
      label: t('projects.experimentsData.draft'),
      tab: 'drafts',
    },
    planned: {
      tone: toneOf('planned'),
      label: t('projects.experimentsData.planned'),
      tab: 'planned',
    },
    in_progress: {
      tone: toneOf('in_progress'),
      label: t('projects.experimentsData.inProgress'),
      tab: 'inprogress',
    },
    in_review: {
      tone: toneOf('in_review'),
      label: t('projects.experimentsData.inReview'),
      tab: 'inreview',
    },
    returned: {
      tone: toneOf('returned'),
      label: t('projects.experimentsData.returned'),
      tab: 'inreview',
    },
    approved: {
      tone: toneOf('approved'),
      label: t('projects.experimentsData.approved'),
      tab: 'approved',
    },
    completed: {
      tone: toneOf('completed'),
      label: t('projects.experimentsData.completed'),
      tab: 'approved',
    },
    locked: {
      tone: toneOf('locked'),
      label: t('projects.experimentsData.locked'),
      tab: 'approved',
    },
    failed: {
      tone: toneOf('failed'),
      label: t('projects.experimentsData.failed'),
      tab: 'approved',
    },
    paused: {
      tone: toneOf('paused'),
      label: t('projects.experimentsData.onHold'),
      tab: 'onhold',
    },
    on_hold: {
      tone: toneOf('on_hold'),
      label: t('projects.experimentsData.onHold'),
      tab: 'onhold',
    },
  } satisfies Partial<Record<string, ExperimentStatusMeta>>),
)

export function experimentStatus(status: string): {
  tone: Tone
  label: string
} {
  const known = effectiveStatuses().get(status)

  return known
    ? { tone: known.tone, label: known.label }
    : {
        tone: 'none',
        label: status
          .replace(/_/g, ' ')
          .replace(/\b\w/g, (c) => c.toUpperCase()),
      }
}

export interface ExperimentListScope {
  projectId?: string

  since?: string
  query?: string

  matchProjectIds?: string[]
  matchOwnerIds?: string[]

  columnFilter?: string
}

export const EXPERIMENT_FILTER_COLUMNS: PostgrestColumns = {
  identifier: 'identifier',
  title: 'title',
  status: {
    column: 'status',
    kind: 'exact',
    derived: { on_hold: 'status.in.(on_hold,paused)' },
  },
  project: { column: 'project_id', kind: 'exact' },
  owner: { column: 'created_by_user_id', kind: 'exact' },
  assignee: { column: 'assignee_user_id', kind: 'exact' },
  reviewer: { column: 'reviewer_user_id', kind: 'exact' },
  plannedEnd: { column: 'planned_end', kind: 'date' },
  created: { column: 'created_at', kind: 'date' },
  updated: { column: 'updated_at', kind: 'date' },
}

export interface ExperimentListFilter extends ExperimentListScope {
  tab: ExperimentTabKey
  userId?: string
}

export type ExperimentListSort = 'updated' | 'id'

export const experimentListQueryKeys = {
  page: (
    workspaceId: string | undefined,
    filter: ExperimentListFilter,
    sort: ExperimentListSort,
    limit: number,
  ) => ['ui-port', 'experiments', workspaceId, filter, sort, limit] as const,
  tabCounts: (userId: string | undefined, scope: ExperimentListScope) =>
    ['ui-port', 'experiments', 'tab-counts', userId, scope] as const,
}

export const EXPERIMENT_LIST_PAGE_SIZE = 300

const EXPERIMENT_FILTER = 'kind=eq.experiment&deleted_at=is.null'

const EXPERIMENT_SELECT =
  'select=id,project_id,identifier,title,status,created_by_user_id,assignee_user_id,reviewer_user_id,planned_end,created_at,updated_at,archived_at'

function statusesForTab(tab: ExperimentStatusTab): string[] {
  const statuses: string[] = []

  for (const [status, entry] of effectiveStatuses()) {
    if (entry.tab === tab) statuses.push(status)
  }

  return statuses
}

function openStatuses(): string[] {
  const statuses: string[] = []

  for (const [status, entry] of effectiveStatuses()) {
    if (entry.tab !== 'approved') statuses.push(status)
  }

  return statuses
}

export function experimentListFilters(filter: ExperimentListFilter): string[] {
  const clauses = [EXPERIMENT_FILTER]

  if (filter.tab === 'archived') clauses.push('archived_at=not.is.null')
  else {
    clauses.push('archived_at=is.null')

    if (filter.tab === 'mine')
      clauses.push(
        `created_by_user_id=eq.${encodeURIComponent(filter.userId ?? '')}`,
      )
    else if (filter.tab === 'open')
      clauses.push(`status=in.(${openStatuses().join(',')})`)
    else if (filter.tab !== 'all')
      clauses.push(`status=in.(${statusesForTab(filter.tab).join(',')})`)
  }

  if (filter.projectId)
    clauses.push(`project_id=eq.${encodeURIComponent(filter.projectId)}`)

  if (filter.since)
    clauses.push(`updated_at=gte.${encodeURIComponent(filter.since)}`)
  const term = (filter.query ?? '').trim()

  if (term) {
    const pattern = encodeURIComponent(containsPattern(term))

    const alternatives = [
      `identifier.ilike.${pattern}`,
      `title.ilike.${pattern}`,
    ]

    if (filter.matchProjectIds?.length)
      alternatives.push(`project_id.in.(${filter.matchProjectIds.join(',')})`)

    if (filter.matchOwnerIds?.length)
      alternatives.push(
        `created_by_user_id.in.(${filter.matchOwnerIds.map(encodeURIComponent).join(',')})`,
      )
    clauses.push(`or=(${alternatives.join(',')})`)
  }

  if (filter.columnFilter) clauses.push(filter.columnFilter)

  return clauses
}

export function toExperimentListRow(
  row: ExperimentWire,
  projectNames: Map<string, string>,
  ownerNames: Map<string, string>,
): ExperimentListRow {
  const updated = Date.parse(row.updated_at)

  return {
    uuid: row.id,
    id: row.identifier,
    title: row.title,
    projectId: row.project_id,
    project: row.project_id ? (projectNames.get(row.project_id) ?? '—') : '—',
    ownerId: row.created_by_user_id,
    owner: ownerNames.get(row.created_by_user_id) ?? '—',
    assignee: row.assignee_user_id
      ? (ownerNames.get(row.assignee_user_id) ?? '—')
      : null,
    status: experimentStatus(row.status),
    statusKey: row.status,
    assigneeId: row.assignee_user_id ?? null,
    reviewerId: row.reviewer_user_id ?? null,
    plannedEnd: row.planned_end ?? null,
    statusTab: row.archived_at
      ? 'archived'
      : (effectiveStatuses().get(row.status)?.tab ?? null),
    protocol: '—',
    protocolRecordId: null,
    protocolVersion: null,
    created: row.created_at.slice(0, 10),
    updated: row.updated_at.slice(0, 10),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    recent:
      !Number.isNaN(updated) && now().getTime() - updated <= RECENT_WINDOW_MS,
  }
}

export const RECENT_WINDOW_MS = 30 * 86_400_000

export function recentSince(): string {
  const hour = 3_600_000

  return new Date(
    Math.floor((now().getTime() - RECENT_WINDOW_MS) / hour) * hour,
  ).toISOString()
}

export function useExperimentRecords(
  workspaceId: string | undefined,
  filter: ExperimentListFilter = { tab: 'all' },
  sort: ExperimentListSort = 'updated',
  limit: number = EXPERIMENT_LIST_PAGE_SIZE,
  client: DataClient = notebookDataClient,
) {
  const words = useWorkflowWordsVersion()

  return useQuery({
    queryKey: [
      ...experimentListQueryKeys.page(workspaceId, filter, sort, limit),
      words,
    ],

    placeholderData: keepPreviousData,
    queryFn: () =>
      client.list<ExperimentWire>(
        'records',
        `?${experimentListFilters(filter).join('&')}&${EXPERIMENT_SELECT}&order=${
          sort === 'id'
            ? 'created_at.desc,identifier_sort.desc'
            : 'updated_at.desc,id.asc'
        }&limit=${limit}`,
      ),
    staleTime: 15_000,
  })
}

export type ExperimentTabCounts = Record<ExperimentTabKey, number>

const TAB_KEYS: readonly ExperimentTabKey[] = [
  'open',
  'all',
  'mine',
  'inprogress',
  'onhold',
  'inreview',
  'approved',
  'planned',
  'drafts',
  'archived',
]

const EMPTY_TAB_COUNTS: ExperimentTabCounts = {
  open: 0,
  all: 0,
  mine: 0,
  inprogress: 0,
  onhold: 0,
  inreview: 0,
  approved: 0,
  planned: 0,
  drafts: 0,
  archived: 0,
}

interface TabCountWire {
  status: string
  archived: boolean
  total: number | string
  mine: number | string
}

export function useExperimentTabCounts(
  userId: string | undefined,
  scope: ExperimentListScope = {},
  enabled = true,
  client: DataClient = notebookDataClient,
) {
  const words = useWorkflowWordsVersion()

  return useQuery({
    queryKey: [...experimentListQueryKeys.tabCounts(userId, scope), words],
    enabled: enabled && Boolean(userId),
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<ExperimentTabCounts> => {
      if (scope.columnFilter) {
        const counts: ExperimentTabCounts = { ...EMPTY_TAB_COUNTS }

        await Promise.all(
          TAB_KEYS.map(async (tab) => {
            counts[tab] = await client.count(
              'records',
              `?${experimentListFilters({ ...scope, tab, userId }).join('&')}`,
            )
          }),
        )

        return counts
      }

      const params = [`p_user_id=${encodeURIComponent(userId ?? '')}`]

      if (scope.projectId)
        params.push(`p_project_id=${encodeURIComponent(scope.projectId)}`)

      if (scope.since) params.push(`p_since=${encodeURIComponent(scope.since)}`)

      if (scope.query?.trim()) {
        params.push(`p_query=${encodeURIComponent(scope.query.trim())}`)

        if (scope.matchProjectIds?.length)
          params.push(
            `p_match_project_ids=${encodeURIComponent(`{${scope.matchProjectIds.join(',')}}`)}`,
          )

        if (scope.matchOwnerIds?.length)
          params.push(
            `p_match_owner_ids=${encodeURIComponent(`{${scope.matchOwnerIds.map((id) => `"${id}"`).join(',')}}`)}`,
          )
      }

      const rows = await client.list<TabCountWire>(
        'rpc/experiment_tab_counts',
        `?${params.join('&')}&select=status,archived,total,mine`,
      )

      const counts: ExperimentTabCounts = { ...EMPTY_TAB_COUNTS }

      for (const row of rows) {
        const total = Number(row.total)

        if (row.archived) {
          counts.archived += total
          continue
        }

        counts.all += total
        counts.mine += Number(row.mine)
        const tab = effectiveStatuses().get(row.status)?.tab

        if (tab) counts[tab] += total

        if (tab && tab !== 'approved') counts.open += total
      }

      return counts
    },
    staleTime: 15_000,
  })
}

interface OpenIssueWire {
  record_id: string
  open_issues: number | string
}

export function useExperimentOpenIssues(
  workspaceId: string | undefined,
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: ['ui-port', 'experiments', 'open-issues', workspaceId],
    queryFn: async () => {
      const rows = await client.list<OpenIssueWire>(
        'rpc/experiment_open_issue_counts',
        '?select=record_id,open_issues',
      )

      return new Map(rows.map((r) => [r.record_id, Number(r.open_issues)]))
    },
    staleTime: 15_000,
  })
}

export function useWorkspaceMemberNames() {
  return useQuery({
    queryKey: workspaceMemberQueryKeys.identities,
    queryFn: fetchWorkspaceMemberIdentities,
    select: (members) =>
      members.map((m) => ({ userId: m.user_id, name: m.name })),
    staleTime: 60_000,
  })
}

export function useProjectNameMap(client: DataClient = notebookDataClient) {
  return useQuery({
    queryKey: ['ui-port', 'experiments', 'projects'],
    queryFn: async () => {
      const rows = await client.list<{ id: string; title: string }>(
        'projects',
        '?select=id,title',
      )

      return new Map(rows.map((r) => [r.id, r.title]))
    },
    staleTime: 60_000,
  })
}

interface ProtocolLinkWire {
  source_record_id: string
  target_record_id: string | null
  target_identifier: string | null
  link_metadata?: { version?: unknown } | null
}

export interface ExperimentProtocol {
  identifier: string
  recordId: string | null
  version: number | null
}

export function useExperimentProtocols(
  experimentIds: string[],
  client: DataClient = notebookDataClient,
) {
  const key = experimentIds.join(',')

  return useQuery({
    queryKey: ['ui-port', 'experiments', 'protocols', key],
    enabled: experimentIds.length > 0,
    queryFn: async () => {
      const map = new Map<string, ExperimentProtocol>()

      const rows = await listByIds(experimentIds, (inList) =>
        client.list<ProtocolLinkWire>(
          'record_links',
          `?source_record_id=in.(${inList})&link_type=eq.protocol&select=source_record_id,target_record_id,target_identifier,link_metadata`,
        ),
      )

      for (const row of rows) {
        if (!row.target_identifier) continue
        map.set(row.source_record_id, {
          identifier: row.target_identifier,
          recordId: row.target_record_id,
          version:
            z.number().safeParse(row.link_metadata?.version).data ?? null,
        })
      }

      return map
    },
    staleTime: 30_000,
  })
}
