import type { DataClient } from './data-client'
import { notebookDataClient } from './notebook-data'
import { objectPath, recordDestination, recordPath } from './navigation'

export interface NotificationItem {
  id: string
  eventType: string
  title: string
  body: string | null
  recordId: string | null
  projectId: string | null

  link?: string | null
  createdAt: string
  readAt: string | null
}

interface NotificationWire {
  id: string
  event_type: string
  title: string
  body: string | null
  record_id: string | null
  project_id: string | null
  link?: string | null
  created_at: string
  read_at: string | null
}

export const notificationsQueryKeys = {
  list: () => ['notifications', 'list'] as const,
}

export const NOTIFICATIONS_FETCH_LIMIT = 50

function toItem(row: NotificationWire): NotificationItem {
  return {
    id: row.id,
    eventType: row.event_type,
    title: row.title,
    body: row.body,
    recordId: row.record_id,
    projectId: row.project_id,
    link: row.link ?? null,
    createdAt: row.created_at,
    readAt: row.read_at,
  }
}

export async function fetchMyNotifications(
  client: DataClient = notebookDataClient,
  limit: number = NOTIFICATIONS_FETCH_LIMIT,
): Promise<NotificationItem[]> {
  const rows = await client.list<NotificationWire>(
    'my_notifications',
    `?select=id,event_type,title,body,record_id,project_id,link,created_at,read_at&order=created_at.desc&limit=${limit}`,
  )

  return rows.map((row) => toItem(row))
}

export async function markNotificationsRead(
  client: DataClient = notebookDataClient,
  ids: string[] | null = null,
): Promise<number> {
  return client.rpc<number>('mark_notifications_read', { p_ids: ids })
}

const REVIEW_EVENTS: ReadonlySet<string> = new Set([
  'review_requested',
  'review_returned_or_signed',
  'signature_requested',
])

export function isReviewNotification(item: NotificationItem): boolean {
  return REVIEW_EVENTS.has(item.eventType) && item.recordId !== null
}

export interface LatestReview {
  revisionId: string
  state: string
}

export async function fetchLatestReviews(
  items: readonly NotificationItem[],
  client: DataClient = notebookDataClient,
): Promise<Map<string, LatestReview>> {
  const recordIds = [
    ...new Set(
      items.flatMap((item) => {
        if (!isReviewNotification(item)) return []
        const id = item.recordId

        return id === null ? [] : [id]
      }),
    ),
  ]

  const latest = new Map<string, LatestReview>()

  if (recordIds.length === 0) return latest

  const rows = await client.list<{
    record_id: string
    revision_id: string
    state: string
  }>(
    'review_submissions',
    `?record_id=in.(${recordIds.map(encodeURIComponent).join(',')})&select=record_id,revision_id,state&order=submitted_at.desc`,
  )

  for (const row of rows) {
    if (!latest.has(row.record_id)) {
      latest.set(row.record_id, {
        revisionId: row.revision_id,
        state: row.state,
      })
    }
  }

  return latest
}

export interface NotificationRecord {
  kind: string
  identifier: string | null
  title: string
}

export async function fetchNotificationRecords(
  items: readonly NotificationItem[],
  client: DataClient = notebookDataClient,
): Promise<Map<string, NotificationRecord>> {
  const ids = [
    ...new Set(items.flatMap((item) => (item.recordId ? [item.recordId] : []))),
  ]

  const found = new Map<string, NotificationRecord>()

  if (ids.length === 0) return found

  const rows = await client.list<{
    id: string
    kind: string
    identifier: string | null
    title: string
  }>(
    'records',
    `?id=in.(${ids.map(encodeURIComponent).join(',')})&select=id,kind,identifier,title`,
  )

  for (const row of rows)
    found.set(row.id, {
      kind: row.kind,
      identifier: row.identifier,
      title: row.title,
    })

  return found
}

export function notificationRecordLabel(
  item: NotificationItem,
  records: ReadonlyMap<string, NotificationRecord> = new Map(),
): string | undefined {
  const record = item.recordId ? records.get(item.recordId) : undefined

  return record
    ? [record.identifier, record.title].filter(Boolean).join(' · ')
    : undefined
}

export function notificationDestination(
  item: NotificationItem,
  latestReviews: ReadonlyMap<string, LatestReview> = new Map(),
  records: ReadonlyMap<string, NotificationRecord> = new Map(),
): string | undefined {
  if (!item.recordId) return item.link ?? undefined

  if (REVIEW_EVENTS.has(item.eventType)) {
    const review = latestReviews.get(item.recordId)

    if (review && review.state !== 'returned') {
      return (
        objectPath('review', review.revisionId) ?? recordPath(item.recordId)
      )
    }
  }

  const record = records.get(item.recordId)

  return record
    ? recordDestination(record.kind, item.recordId)
    : recordPath(item.recordId)
}
