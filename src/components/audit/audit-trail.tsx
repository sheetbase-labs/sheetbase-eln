import type { ReactNode } from 'react'

import { AUDIT_TYPE_ICONS } from './audit-icons'
import { HistoryTimeline } from './history-timeline'
import type { HistoryEntry, HistoryRetry } from './history-timeline'
import type { IconName } from '#/components/icons'
import { t } from '#/copy'

export interface AuditActor {
  name: string

  unknown?: boolean

  userId?: string | null
}

export interface AuditEvent {
  id: string

  type: string
  title: string
  actor?: AuditActor

  timestamp: string

  target?: string
  icon?: IconName
}

export interface AuditTrailProps {
  events: AuditEvent[]
  loading?: boolean

  error?: ReactNode

  retry?: HistoryRetry

  totalCount?: number
  onLoadMore?: () => void
  loadingMore?: boolean

  maxHeight?: string
  className?: string
}

function eventSentence(event: AuditEvent): string {
  const actor = event.actor
    ? event.actor.unknown
      ? t('projects.auditTrail.someone')
      : event.actor.name
    : t('projects.auditTrail.system')

  const target = event.target
    ? t('projects.auditTrail.onTarget', { target: event.target })
    : ''

  return t('projects.auditTrail.sentence', {
    actor,
    title: event.title.toLowerCase(),
    target,
    timestamp: event.timestamp,
  })
}

function toEntry(event: AuditEvent): HistoryEntry {
  return {
    id: event.id,
    icon: event.icon ?? AUDIT_TYPE_ICONS[event.type] ?? 'history',
    title: event.title,
    actor: event.actor?.unknown
      ? t('projects.auditTrail.unknownUser')
      : (event.actor?.name ?? t('projects.auditTrail.system')),
    actorUserId: event.actor?.unknown ? null : event.actor?.userId,
    time: event.timestamp,
    detail: event.target,
    sentence: eventSentence(event),
  }
}

export function AuditTrail({
  events,
  loading = false,
  error = null,
  retry,
  totalCount,
  onLoadMore,
  loadingMore = false,
  maxHeight = '24rem',
  className,
}: AuditTrailProps) {
  const hasMore = totalCount !== undefined && events.length < totalCount

  return (
    <HistoryTimeline
      entries={events.map(toEntry)}
      ariaLabel={t('projects.auditTrail.label')}
      emptyMessage={t('projects.auditTrail.empty.title')}
      emptyDescription={t('projects.auditTrail.empty.body')}
      loading={loading}
      error={error}
      retry={retry}
      maxHeight={maxHeight}
      className={className}
      loadMore={
        hasMore && onLoadMore
          ? {
              onClick: onLoadMore,
              busy: loadingMore,
            }
          : undefined
      }
      footer={
        totalCount !== undefined
          ? t('projects.auditTrail.showing', {
              shown: events.length,
              total: totalCount,
            })
          : undefined
      }
    />
  )
}
