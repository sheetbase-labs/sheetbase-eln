import { useMemo } from 'react'

import { useUserNames } from '#/lib/user-names'
import { AuditTrail } from './audit-trail'
import { mapTimelineEvents } from './record-history-events'
import { Button } from '#/components/ui/button'
import type { TimelineEventWire } from '#/lib/sign-002'
import { t } from '#/copy'
import { SectionHeading } from '#/components/ui/section-heading'

export interface RecordHistoryTimelineProps {
  events: TimelineEventWire[]
  loading?: boolean
  error?: unknown

  revisionId?: string | null

  integrityDigest?: string | null
  currentUserId?: string
  currentUserName?: string
  onRefresh?: () => void
  refreshing?: boolean
}

export function RecordHistoryTimeline({
  events,
  loading = false,
  error,
  revisionId,
  integrityDigest,
  currentUserId,
  currentUserName,
  onRefresh,
  refreshing = false,
}: RecordHistoryTimelineProps) {
  const actorIds = useMemo(
    () =>
      events.flatMap((event) => (event.actorUserId ? [event.actorUserId] : [])),
    [events],
  )

  const { names } = useUserNames(
    actorIds,
    currentUserId && currentUserName
      ? { id: currentUserId, name: currentUserName }
      : undefined,
  )

  const mapped = mapTimelineEvents(
    events,
    currentUserId,
    currentUserName,
    (userId) => names[userId],
  )

  return (
    <section
      aria-label={t('projects.recordHistory.label')}
      className="space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionHeading
          level="group"
          className="min-w-0"
          description={t('projects.recordHistory.description')}
        >
          {t('projects.recordHistory.title')}
        </SectionHeading>
        {onRefresh ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={onRefresh}
            disabled={refreshing}
          >
            {refreshing
              ? t('projects.recordHistory.refreshing')
              : t('common.actions.refresh')}
          </Button>
        ) : null}
      </div>
      <AuditTrail
        events={mapped}
        totalCount={mapped.length}
        loading={loading}
        error={error ? t('projects.recordHistory.loadFailed') : null}
        retry={onRefresh ? { onClick: onRefresh, busy: refreshing } : undefined}
      />
      {revisionId ? (
        <p className="font-mono text-caption text-fg-muted">
          {t('projects.recordHistory.revision', {
            id: revisionId.slice(0, 12),
          })}
          {integrityDigest
            ? ` · ${t('projects.recordHistory.integrity', { digest: integrityDigest.slice(0, 16) })}`
            : ''}
        </p>
      ) : null}
    </section>
  )
}
