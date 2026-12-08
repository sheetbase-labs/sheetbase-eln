import { unknownPersonLabel } from '#/lib/unknown-person'
import { Avatar } from '#/components/ui/avatar'
import { AUDIT_ENTITY_ICONS, AUDIT_OPERATION_ICONS } from './audit-icons'
import { HistoryTimeline } from './history-timeline'
import type { HistoryEntry } from './history-timeline'
import { Badge } from '#/components/ui/badge'
import {
  auditLinkFor,
  describeAuditEvent,
  groupAuditEvents,
} from '#/lib/audit-history'
import type { AuditEventWire } from '#/lib/audit-history'
import { formatNotebookDateTime, formatRelativeTime } from '#/lib/notebook-data'
import { t } from '#/copy'

export interface ObjectHistoryTimelineProps {
  events: AuditEventWire[]
  loading?: boolean
  error?: string | null
  hasMore?: boolean
  onLoadMore?: () => void
  loadingMore?: boolean
  maxHeight?: string
  className?: string
}

function actorLabel(event: AuditEventWire): string {
  if (event.actorCredentialId) return t('projects.objectHistory.apiCredential')

  if (event.actorName) return event.actorName

  if (event.actorUserId) return unknownPersonLabel(event.actorUserId)

  return t('projects.objectHistory.system')
}

function iconFor(event: AuditEventWire) {
  return (
    AUDIT_OPERATION_ICONS[event.operation] ??
    AUDIT_ENTITY_ICONS[event.entityType] ??
    'history'
  )
}

function rawPayload(event: AuditEventWire) {
  return {
    sequence: event.sequence,
    entityType: event.entityType,
    operation: event.operation,
    actorUserId: event.actorUserId,
    payload: event.payload,
  }
}

function toEntry(group: {
  primary: AuditEventWire
  related: AuditEventWire[]
}): HistoryEntry {
  const described = describeAuditEvent(group.primary)

  const correlated =
    group.related.length > 0 && group.primary.entityType === 'api_credential'

  return {
    id: group.primary.id,
    icon: iconFor(group.primary),
    title: (
      <>
        {group.primary.actorUserId && !group.primary.actorCredentialId ? (
          <Avatar
            userId={group.primary.actorUserId}
            name={actorLabel(group.primary)}
            size="xs"
            aria-hidden
          />
        ) : null}
        <span className="font-medium">{actorLabel(group.primary)}</span>
        <span className="text-fg-muted">{described.action}</span>
        <span className="truncate font-medium">
          {described.sentenceSubject}
        </span>
      </>
    ),
    badge: correlated ? (
      <Badge variant="kind" className="h-4 px-1 text-[10px]">
        {t('projects.objectHistory.rotation')}
      </Badge>
    ) : undefined,
    time: formatRelativeTime(group.primary.createdAt),
    dateTime: group.primary.createdAt,
    detail: formatNotebookDateTime(group.primary.createdAt, { zone: true }),
    changes: described.changes,
    related: group.related.map((related) => {
      const relatedDescribed = describeAuditEvent(related)

      return {
        id: related.id,
        text: `${relatedDescribed.action} ${relatedDescribed.sentenceSubject}`,
      }
    }),
    link: auditLinkFor(group.primary),
    raw: rawPayload(group.primary),
  }
}

export function ObjectHistoryTimeline({
  events,
  loading = false,
  error = null,
  hasMore = false,
  onLoadMore,
  loadingMore = false,
  maxHeight = '32rem',
  className,
}: ObjectHistoryTimelineProps) {
  const entries = groupAuditEvents(events).map(toEntry)

  return (
    <HistoryTimeline
      entries={entries}
      ariaLabel={t('projects.objectHistory.label')}
      emptyMessage={t('projects.objectHistory.empty.title')}
      emptyDescription={t('projects.objectHistory.empty.body')}
      loading={loading}
      error={error}
      maxHeight={maxHeight}
      className={className}
      loadMore={
        hasMore && onLoadMore
          ? { onClick: onLoadMore, busy: loadingMore }
          : undefined
      }
    />
  )
}
