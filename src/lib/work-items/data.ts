import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { z } from 'zod'

import { DataClientError } from '../data-client'
import type { DataClient } from '../data-client'
import { notebookDataClient } from '../notebook-data'
import type { InboxCounts, InboxTab, WorkItemType } from './predicate'
import { now as appNow } from '#/lib/clock'
import { daysUntilDate } from '#/lib/calendar-days'
import { formatDate } from '#/lib/format-date'

export type WorkItemKind =
  | 'review_requested'
  | 'witness_requested'
  | 'run_failed'
  | 'run_waiting'
  | 'data_issue'
  | 'material_expiring'
  | 'reorder_requested'
  | 'reorder_incoming'
  | 'request_submitted'
  | 'request_update'
  | 'shipment_incoming'
  | 'cell_conflict'
  | 'approval_requested'
  | 'review_returned'
  | 'approval_unsigned'
  | 'witness_signed'
  | 'access_requested'
  | 'access_decided'
  | 'agent_proposal'
  | 'agent_action_request'
  | 'watcher_finding'
  | 'qc_violation'
  | 'plugin_note'
  | 'pipeline_item'
  | 'invitation_accepted'
  | 'verification_requested'
  | 'verification_granted'
  | 'sample_awaiting_release'
  | 'sample_hold_exceeded'
  | 'calibration_overdue'
  | 'qualification_requested'
  | 'qualification_granted'
  | 'following'
  | 'project_following'

export type WorkItemState =
  'needs_action' | 'following' | 'overdue' | 'done_today'

export interface WorkItemWire {
  kind: string
  record_id: string | null
  identifier: string | null
  title: string | null
  project_id: string | null
  reason: string | null
  due_at: string | null
  state: string
  created_at: string | null
  source_type?: string | null
  source_id?: string | null
  parser_version_id?: string | null
  connector_id?: string | null
  revision_id?: string | null
  dataset_id?: string | null
  row_id?: string | null
  field_id?: string | null
}

export interface WorkItem {
  kind: WorkItemKind
  recordId: string | null
  identifier: string | null
  title: string
  projectId: string | null
  reason: string
  dueAt: string | null
  state: WorkItemState
  createdAt: string | null
  sourceType?: string | null
  sourceId?: string | null
  parserVersionId?: string | null
  connectorId?: string | null
  revisionId?: string | null
  datasetId?: string | null
  rowId?: string | null
  fieldId?: string | null
}

const KINDS = [
  'review_requested',
  'witness_requested',
  'run_failed',
  'run_waiting',
  'data_issue',
  'material_expiring',
  'reorder_requested',
  'reorder_incoming',
  'request_submitted',
  'request_update',
  'shipment_incoming',
  'cell_conflict',
  'approval_requested',
  'review_returned',
  'approval_unsigned',
  'witness_signed',
  'access_requested',
  'access_decided',
  'agent_proposal',
  'agent_action_request',
  'watcher_finding',
  'qc_violation',
  'plugin_note',
  'pipeline_item',
  'invitation_accepted',
  'verification_requested',
  'verification_granted',
  'sample_awaiting_release',
  'sample_hold_exceeded',
  'calibration_overdue',
  'qualification_requested',
  'qualification_granted',
  'following',
  'project_following',
] as const satisfies readonly WorkItemKind[]

const STATES = [
  'needs_action',
  'following',
  'overdue',
  'done_today',
] as const satisfies readonly WorkItemState[]

const kindSchema = z.enum(KINDS).catch('following')

const stateSchema = z.enum(STATES).catch('needs_action')

function asKind(value: string): WorkItemKind {
  return kindSchema.parse(value)
}

function asState(value: string): WorkItemState {
  return stateSchema.parse(value)
}

function sentenceFromKey(key: string): string {
  const words = key.replace(/_+/g, ' ').trim()

  return words.charAt(0).toUpperCase() + words.slice(1)
}

export function isMachineKey(value: string | null): boolean {
  return value !== null && /^[a-z0-9]+(?:_[a-z0-9]+)+$/.test(value)
}

export function toWorkItem(row: WorkItemWire, now: Date = appNow()): WorkItem {
  const dueAt = row.due_at
  let state = asState(row.state)

  if (state === 'needs_action' && dueAt && Date.parse(dueAt) < now.getTime()) {
    state = 'overdue'
  }

  const keyOnly = !row.title && isMachineKey(row.identifier)

  const item: WorkItem = {
    kind: asKind(row.kind),
    recordId: row.record_id,
    identifier: row.identifier,
    title: keyOnly
      ? sentenceFromKey(row.identifier!)
      : (row.title ?? row.identifier ?? 'Untitled'),
    projectId: row.project_id,
    reason: readableReason(row.reason ?? ''),
    dueAt,
    state,
    createdAt: row.created_at,
    datasetId: row.dataset_id,
    rowId: row.row_id,
    fieldId: row.field_id,
  }

  if (row.revision_id) item.revisionId = row.revision_id

  if (row.source_type) {
    item.sourceType = row.source_type
    item.sourceId = row.source_id
    item.parserVersionId = row.parser_version_id
    item.connectorId = row.connector_id
  }

  return item
}

export const workItemsQueryKeys = {
  list: () => ['work-items', 'list'] as const,
  seen: () => ['work-items', 'seen'] as const,
}

export const WORK_ITEMS_FETCH_LIMIT = 200

const WORK_ITEMS_TIMEOUT_MS = 30_000

async function fetchWithTimeout<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined

  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new DataClientError(
                'timeout',
                'Your inbox did not answer in time.',
                0,
              ),
            ),
          WORK_ITEMS_TIMEOUT_MS,
        )
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

export async function fetchWorkItems(
  client: DataClient = notebookDataClient,
  limit: number = WORK_ITEMS_FETCH_LIMIT,
): Promise<WorkItem[]> {
  const rows = await fetchWithTimeout(
    client.list<WorkItemWire>(
      'my_work_items',
      `?select=kind,record_id,identifier,title,project_id,reason,due_at,state,created_at,source_type,source_id,parser_version_id,connector_id,revision_id&order=due_at.asc,created_at.desc&limit=${limit}`,
    ),
  )

  return rows.map((row) => toWorkItem(row))
}

export async function fetchSeenItemKeys(
  client: DataClient = notebookDataClient,
): Promise<Set<string>> {
  const rows = await client.list<{ item_key: string }>(
    'work_item_views',
    '?select=item_key',
  )

  return new Set(rows.map((row) => row.item_key))
}

export async function fetchNeedsActionCounts(
  client: DataClient = notebookDataClient,
): Promise<InboxCounts> {
  const rows = await client.rpc<InboxCounts[]>('inbox_needs_action_counts', {})

  if (rows.length === 0) {
    throw new DataClientError(
      'invalid_count',
      'The server did not return an exact count.',
      0,
    )
  }

  const [counts] = rows

  return { total: counts.total, reviews: counts.reviews }
}

export function useWorkItems(client: DataClient = notebookDataClient) {
  return useQuery({
    queryKey: workItemsQueryKeys.list(),
    queryFn: () => fetchWorkItems(client),
    staleTime: 30_000,
    retry: false,
  })
}

export interface InboxPage {
  items: WorkItem[]
  total: number
  offset: number
  tabs: Partial<Record<InboxTab, number>>
  types: Partial<Record<WorkItemType, number>>
}

export async function fetchInboxPage(
  client: DataClient,
  tab: InboxTab,
  type: WorkItemType | undefined,
  offset = 0,
): Promise<InboxPage> {
  const page = await fetchWithTimeout(
    client.rpc<Omit<InboxPage, 'items'> & { items: WorkItemWire[] }>(
      'inbox_work_items_page',
      { p_tab: tab, p_type: type ?? null, p_limit: 100, p_offset: offset },
    ),
  )

  return { ...page, items: page.items.map((row) => toWorkItem(row)) }
}

export function useInboxPage(
  tab: InboxTab,
  type?: WorkItemType,
  { enabled = true }: { enabled?: boolean } = {},
) {
  return useInfiniteQuery({
    enabled,
    queryKey: ['work-items', 'page', tab, type],
    queryFn: ({ pageParam }) =>
      fetchInboxPage(notebookDataClient, tab, type, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last) =>
      last.offset + last.items.length < last.total
        ? last.offset + last.items.length
        : undefined,
    staleTime: 15_000,
    retry: false,
  })
}

export function countByKind(
  items: readonly WorkItem[],
): Record<WorkItemKind, number> {
  const counts: Record<WorkItemKind, number> = {
    review_requested: 0,
    witness_requested: 0,
    run_failed: 0,
    run_waiting: 0,
    data_issue: 0,
    material_expiring: 0,
    reorder_requested: 0,
    reorder_incoming: 0,
    request_submitted: 0,
    request_update: 0,
    shipment_incoming: 0,
    cell_conflict: 0,
    approval_requested: 0,
    review_returned: 0,
    approval_unsigned: 0,
    witness_signed: 0,
    access_requested: 0,
    access_decided: 0,
    agent_proposal: 0,
    agent_action_request: 0,
    watcher_finding: 0,
    qc_violation: 0,
    plugin_note: 0,
    pipeline_item: 0,
    invitation_accepted: 0,
    verification_requested: 0,
    verification_granted: 0,
    sample_awaiting_release: 0,
    sample_hold_exceeded: 0,
    calibration_overdue: 0,
    qualification_requested: 0,
    qualification_granted: 0,
    following: 0,
    project_following: 0,
  }

  for (const item of items) counts[item.kind] += 1

  return counts
}

export interface WorkItemGroups {
  overdue: WorkItem[]

  today: WorkItem[]

  nextSevenDays: WorkItem[]

  later: WorkItem[]

  following: WorkItem[]
}

export function readableReason(reason: string): string {
  return reason.replace(/\b\d{4}-\d{2}-\d{2}\b/g, (day) =>
    formatDate(`${day}T12:00:00Z`),
  )
}

export function dueLabel(dueAt: string | null, now: Date = appNow()): string {
  if (!dueAt) return '—'
  const due = Date.parse(dueAt)

  if (Number.isNaN(due)) return '—'
  const day = formatDate(dueAt, { year: false })
  const late = -(daysUntilDate(dueAt, now) ?? 0)

  if (late <= 0) return `Due ${day}`

  return `Due ${day} · ${late} ${late === 1 ? 'day' : 'days'} overdue`
}

/** Someone is waiting on you for these, so with no due date they still lead. */
const WAITING_ON_YOU: ReadonlySet<WorkItemKind> = new Set([
  'review_returned',
  'witness_requested',
  'approval_unsigned',
])

export function groupWorkItems(
  items: readonly WorkItem[],
  now: Date = appNow(),
): WorkItemGroups {
  const groups: WorkItemGroups = {
    overdue: [],
    today: [],
    nextSevenDays: [],
    later: [],
    following: [],
  }

  for (const item of items) {
    if (item.state === 'following' || item.kind === 'following') {
      groups.following.push(item)
      continue
    }

    const days = item.dueAt ? daysUntilDate(item.dueAt, now) : null

    if (days === null && WAITING_ON_YOU.has(item.kind)) {
      groups.today.push(item)
    } else if (days === null) {
      groups.later.push(item)
    } else if (days < 0) {
      groups.overdue.push(item)
    } else if (days === 0) {
      groups.today.push(item)
    } else if (days <= 7) {
      groups.nextSevenDays.push(item)
    } else {
      groups.later.push(item)
    }
  }

  return groups
}
