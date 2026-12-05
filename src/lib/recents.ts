import { sampleStatus } from '#/components/samples/samples-data'
import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'

import type { DataClient } from './data-client'
import { notebookDataClient } from './notebook-data'
import type { ChangeEventRecordWire, ProjectWire } from './notebook-data'
import {
  datasetPath,
  notebookTemplatePath,
  projectPath,
  recordDestination,
  sheetPath,
} from './navigation'
import { statusWord } from '#/lib/status-words'

type ChangeEventSignalWire = Omit<ChangeEventRecordWire, 'payload'>

export type RecentObjectKind =
  'record' | 'dataset' | 'sheet' | 'project' | 'notebook_template'

export type RecentSignal = 'edited' | 'reviewed' | 'viewed'

export interface RecentViewWire {
  user_id: string
  object_kind: RecentObjectKind
  object_id: string
  viewed_at: string
}

export interface RecentView {
  kind: RecentObjectKind
  id: string
  viewedAt: string
}

export interface RecentSignalEvent {
  kind: RecentObjectKind
  id: string
  at: string
  signal: 'edited' | 'reviewed'
}

export interface DerivedRecentItem {
  kind: RecentObjectKind
  id: string

  lastActivityAt: string

  signal: RecentSignal
  viewedAt: string | null
  editedAt: string | null
  reviewedAt: string | null
}

export interface RecentItem {
  kind: RecentObjectKind
  id: string
  label: string

  identifier: string | null
  destination: string
  signal: RecentSignal
  lastActivityAt: string
  viewedAt: string | null
  editedAt: string | null

  status: string | null
}

export const recentsQueryKeys = {
  recents: (userId: string, limit: number) =>
    ['recents', 'recents', userId, limit] as const,
}

export const RECENTS_LIMIT = 20

export const RECENTS_CANDIDATE_MULTIPLIER = 3

export const RECENTS_SIGNAL_PAGE_SIZE = 300

export const RECENTS_SIGNAL_MAX_PAGES = 2

const EDIT_OPERATIONS = new Set(['create', 'update', 'amend'])

export function signalEventsFromChangeEvents(
  rows: ChangeEventSignalWire[],
): RecentSignalEvent[] {
  const signals: RecentSignalEvent[] = []

  for (const row of rows) {
    if (!EDIT_OPERATIONS.has(row.operation)) continue
    const at = row.created_at

    switch (row.entity_type) {
      case 'record':
        signals.push({
          kind: 'record',
          id: row.entity_uuid,
          at,
          signal: 'edited',
        })
        break
      case 'block':
      case 'record_link':
        if (row.record_id) {
          signals.push({
            kind: 'record',
            id: row.record_id,
            at,
            signal: 'edited',
          })
        }

        break
      case 'review_submission':
        if (row.record_id) {
          signals.push({
            kind: 'record',
            id: row.record_id,
            at,
            signal: 'reviewed',
          })
        }

        break
      case 'sheet_instance':
        signals.push({
          kind: 'sheet',
          id: row.entity_uuid,
          at,
          signal: 'edited',
        })
        break
      case 'dataset':
        signals.push({
          kind: 'dataset',
          id: row.entity_uuid,
          at,
          signal: 'edited',
        })
        break
      case 'project':
        signals.push({
          kind: 'project',
          id: row.entity_uuid,
          at,
          signal: 'edited',
        })
        break
      case 'notebook_template':
        signals.push({
          kind: 'notebook_template',
          id: row.entity_uuid,
          at,
          signal: 'edited',
        })
        break
      default:
        break
    }
  }

  return signals
}

interface RecentAccumulator {
  kind: RecentObjectKind
  id: string
  viewedAt: string | null
  editedAt: string | null
  reviewedAt: string | null
}

function newer(a: string | null, b: string | null): string | null {
  if (!a) return b

  if (!b) return a

  return Date.parse(b) > Date.parse(a) ? b : a
}

export function buildRecentItems(args: {
  views: RecentView[]
  signals: RecentSignalEvent[]
  limit?: number
}): DerivedRecentItem[] {
  const limit = args.limit ?? RECENTS_LIMIT
  const byKey = new Map<string, RecentAccumulator>()
  const keyFor = (kind: RecentObjectKind, id: string) => `${kind}:${id}`

  for (const view of args.views) {
    const key = keyFor(view.kind, view.id)

    const acc = byKey.get(key) ?? {
      kind: view.kind,
      id: view.id,
      viewedAt: null,
      editedAt: null,
      reviewedAt: null,
    }

    acc.viewedAt = newer(acc.viewedAt, view.viewedAt)
    byKey.set(key, acc)
  }

  for (const signal of args.signals) {
    const key = keyFor(signal.kind, signal.id)

    const acc = byKey.get(key) ?? {
      kind: signal.kind,
      id: signal.id,
      viewedAt: null,
      editedAt: null,
      reviewedAt: null,
    }

    if (signal.signal === 'edited')
      acc.editedAt = newer(acc.editedAt, signal.at)
    else acc.reviewedAt = newer(acc.reviewedAt, signal.at)
    byKey.set(key, acc)
  }

  const items: DerivedRecentItem[] = []

  for (const acc of byKey.values()) {
    const lastActivityAt = newer(
      newer(acc.editedAt, acc.reviewedAt),
      acc.viewedAt,
    )

    if (!lastActivityAt) continue
    let signal: RecentSignal = 'viewed'

    if (acc.editedAt === lastActivityAt) signal = 'edited'
    else if (acc.reviewedAt === lastActivityAt) signal = 'reviewed'
    items.push({ ...acc, lastActivityAt, signal })
  }

  items.sort((a, b) => {
    const diff = Date.parse(b.lastActivityAt) - Date.parse(a.lastActivityAt)

    if (diff !== 0) return diff

    if (a.kind !== b.kind) return a.kind < b.kind ? -1 : 1

    return a.id < b.id ? -1 : 1
  })

  return items.slice(0, limit)
}

export function toRecentView(row: RecentViewWire): RecentView {
  return {
    kind: row.object_kind,
    id: row.object_id,
    viewedAt: row.viewed_at,
  }
}

export function fetchRecentViews(
  client: DataClient = notebookDataClient,
  limit = 50,
): Promise<RecentView[]> {
  return client
    .list<RecentViewWire>(
      'recently_viewed',
      `?order=viewed_at.desc&limit=${limit}&select=user_id,object_kind,object_id,viewed_at`,
    )
    .then((rows) => rows.map(toRecentView))
}

export async function fetchMyRecentSignals(
  client: DataClient,
  userId: string,
  options: {
    targetDistinct?: number

    pageSize?: number

    maxPages?: number
  } = {},
): Promise<RecentSignalEvent[]> {
  const targetDistinct =
    options.targetDistinct ?? RECENTS_LIMIT * RECENTS_CANDIDATE_MULTIPLIER

  const pageSize = options.pageSize ?? RECENTS_SIGNAL_PAGE_SIZE
  const maxPages = options.maxPages ?? RECENTS_SIGNAL_MAX_PAGES

  const baseQuery =
    `?actor_user_id=eq.${userId}&operation=in.(create,update,amend)` +
    `&order=created_at.desc&select=id,entity_type,entity_uuid,operation,record_id,actor_user_id,created_at`

  const signals: RecentSignalEvent[] = []
  let offset = 0

  for (let page = 0; page < maxPages; page += 1) {
    const query =
      `${baseQuery}&limit=${pageSize}` + (offset > 0 ? `&offset=${offset}` : '')

    const rows = await client.list<ChangeEventSignalWire>(
      'change_events',
      query,
    )

    signals.push(...signalEventsFromChangeEvents(rows))
    offset += rows.length
    const distinct = new Set(signals.map((s) => `${s.kind}:${s.id}`)).size

    if (rows.length < pageSize || distinct >= targetDistinct) break
  }

  return signals
}

export function recordRecentView(
  client: DataClient,
  kind: RecentObjectKind,
  objectId: string,
): Promise<string | null> {
  return client
    .rpc<unknown>('record_recent_view', {
      p_object_kind: kind,
      p_object_id: objectId,
    })
    .then((row) =>
      z
        .union([
          z.string(),
          z
            .object({ viewed_at: z.string().nullish() })
            .nullable()
            .transform((value) => value?.viewed_at ?? null),
        ])
        .parse(row),
    )
}

interface RecordLabelWire {
  id: string
  kind: string
  identifier: string
  title: string
  status: string
  archived_at: string | null
  deleted_at: string | null
}

interface DatasetLabelWire {
  id: string
  display_id: string | null
  name: string
  lifecycle: string
}

interface SheetLabelWire {
  id: string
  display_id: string | null
  name: string
  lifecycle: string
}

interface TemplateLabelWire {
  id: string
  key: string
  display_id: string | null
  name: string
  lifecycle: string
}

const ID_BATCH_SIZE = 10

async function listByIds<T>(
  client: DataClient,
  resource: string,
  ids: string[] | undefined,
  select: string,
): Promise<T[]> {
  if (!ids) return []
  const batches: string[][] = []

  for (let i = 0; i < ids.length; i += ID_BATCH_SIZE)
    batches.push(ids.slice(i, i + ID_BATCH_SIZE))

  const pages = await Promise.all(
    batches.map((batch) =>
      client.list<T>(resource, `?id=in.(${batch.join(',')})&select=${select}`),
    ),
  )

  return pages.flat()
}

export async function resolveRecentItems(
  client: DataClient,
  items: DerivedRecentItem[],
): Promise<RecentItem[]> {
  if (items.length === 0) return []

  const idsByKind = new Map<RecentObjectKind, string[]>()

  for (const item of items) {
    const ids = idsByKind.get(item.kind) ?? []
    ids.push(item.id)
    idsByKind.set(item.kind, ids)
  }

  const [recordRows, datasetRows, sheetRows, projectRows, templateRows] =
    await Promise.all([
      listByIds<RecordLabelWire & { project_id: string | null }>(
        client,
        'records',
        idsByKind.get('record'),
        'id,kind,identifier,title,status,archived_at,deleted_at',
      ),
      listByIds<DatasetLabelWire>(
        client,
        'datasets',
        idsByKind.get('dataset'),
        'id,display_id,name,lifecycle',
      ),
      listByIds<SheetLabelWire>(
        client,
        'sheet_instances',
        idsByKind.get('sheet'),
        'id,display_id,name,lifecycle',
      ),
      listByIds<ProjectWire & { display_id: string | null }>(
        client,
        'projects',
        idsByKind.get('project'),
        'id,key,display_id,title,status,archived_at',
      ),
      listByIds<TemplateLabelWire>(
        client,
        'notebook_templates',
        idsByKind.get('notebook_template'),
        'id,key,display_id,name,lifecycle',
      ),
    ])

  const recordById = new Map(
    recordRows.map((r) => [
      r.id,
      {
        kind: r.kind,
        identifier: r.identifier,
        title: r.title,
        status: r.status,
        resumable: r.deleted_at === null && r.archived_at === null,
      },
    ]),
  )

  const datasetById = new Map(
    datasetRows.map((d) => [
      d.id,
      {
        displayId: d.display_id,
        name: d.name,
        status: d.lifecycle,
        resumable: d.lifecycle === 'active',
      },
    ]),
  )

  const sheetById = new Map(
    sheetRows.map((s) => [
      s.id,
      {
        displayId: s.display_id,
        name: s.name,
        status: s.lifecycle,
        resumable: s.lifecycle === 'active',
      },
    ]),
  )

  const templateById = new Map(
    templateRows.map((t) => [
      t.id,
      {
        key: t.display_id ?? t.key,
        name: t.name,
        status: t.lifecycle,
        resumable: t.lifecycle === 'active',
      },
    ]),
  )

  const projectById = new Map(
    projectRows.map((p) => [
      p.id,
      {
        key: p.display_id ?? p.key,
        title: p.title,
        status: p.status,
        resumable: p.archived_at === null,
      },
    ]),
  )

  const resolved: RecentItem[] = []

  for (const item of items) {
    switch (item.kind) {
      case 'record': {
        const record = recordById.get(item.id)

        if (!record || !record.resumable) break
        resolved.push({
          ...item,
          label: record.title,
          identifier: record.identifier,
          destination: recordDestination(record.kind, item.id),
          status: record.status,
        })
        break
      }

      case 'dataset': {
        const dataset = datasetById.get(item.id)

        if (!dataset || !dataset.resumable) break
        resolved.push({
          ...item,
          label: dataset.name,
          identifier: dataset.displayId,
          destination: datasetPath(item.id),
          status: dataset.status,
        })
        break
      }

      case 'sheet': {
        const sheet = sheetById.get(item.id)

        if (!sheet || !sheet.resumable) break
        resolved.push({
          ...item,
          label: sheet.name,
          identifier: sheet.displayId,
          destination: sheetPath(item.id),
          status: sheet.status,
        })
        break
      }

      case 'project': {
        const project = projectById.get(item.id)

        if (!project || !project.resumable) break
        resolved.push({
          ...item,
          label: project.title,
          identifier: project.key,
          destination: projectPath(item.id),
          status: project.status,
        })
        break
      }

      case 'notebook_template': {
        const template = templateById.get(item.id)

        if (!template || !template.resumable) break
        resolved.push({
          ...item,
          label: template.name,
          identifier: template.key,
          destination: notebookTemplatePath(item.id),
          status: template.status,
        })
        break
      }
    }
  }

  return resolved
}

const OBJECT_NOUNS: Record<RecentObjectKind, string> = {
  record: 'record',
  dataset: 'dataset',
  sheet: 'sheet',
  project: 'project',
  notebook_template: 'template',
}

export function describeRecentChange(
  item: Pick<RecentItem, 'kind' | 'signal'>,
): string {
  const noun = OBJECT_NOUNS[item.kind]

  if (item.signal === 'reviewed') return 'Submitted for review'

  if (item.signal === 'edited') return `Edited ${noun}`

  return `Viewed ${noun}`
}

export function recentStatusLabel(
  item: Pick<RecentItem, 'status'> & { destination?: string },
): string | null {
  if (!item.status) return null

  if (item.destination?.startsWith('/samples/'))
    return sampleStatus(item.status).label

  return statusWord(item.status)
}

export async function fetchRecentItems(
  client: DataClient,
  userId: string,
  limit = RECENTS_LIMIT,
): Promise<RecentItem[]> {
  const candidateLimit = limit * RECENTS_CANDIDATE_MULTIPLIER

  const [views, signals] = await Promise.all([
    fetchRecentViews(client, candidateLimit * 2),
    fetchMyRecentSignals(client, userId, { targetDistinct: candidateLimit }),
  ])

  const derived = buildRecentItems({ views, signals, limit: candidateLimit })
  const resolved = await resolveRecentItems(client, derived)

  return resolved.slice(0, limit)
}

export function useRecentViewTracking(
  kind: RecentObjectKind,
  objectId: string | null | undefined,
  client: DataClient = notebookDataClient,
): void {
  const queryClient = useQueryClient()
  useEffect(() => {
    if (!objectId) return
    recordRecentView(client, kind, objectId)
      .then((viewedAt) => {
        if (!viewedAt) return
        void queryClient.invalidateQueries({ queryKey: ['recents'] })
        void queryClient.invalidateQueries({ queryKey: ['home-recents'] })

        if (kind === 'project') {
          void queryClient.invalidateQueries({
            queryKey: ['home-first-run-project-opens'],
          })
        }
      })
      .catch(() => {
        /* best-effort: a failed view write never blocks the page */
      })
  }, [client, kind, objectId, queryClient])
}
