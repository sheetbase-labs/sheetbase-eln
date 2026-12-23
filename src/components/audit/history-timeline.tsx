import type { ReactNode } from 'react'

import { LoadMore } from '#/components/ui/load-more'
import { Icon } from '#/components/icons'
import type { IconName } from '#/components/icons'
import { Avatar } from '#/components/ui/avatar'
import { Button } from '#/components/ui/button'
import { EmptyState } from '#/components/ui/empty-state'
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from '#/components/ui/collapsible'
import { Notice } from '#/components/ui/alert'
import { Skeleton } from '#/components/ui/skeleton'
import {
  Timeline,
  TimelineContent,
  TimelineHeader,
  TimelineIndicator,
  TimelineItem,
  TimelineSeparator,
  TimelineTitle,
} from '#/components/reui/timeline'
import { readableChangeValue } from '#/lib/audit-history'
import type { AuditLink, FieldChange } from '#/lib/audit-history'
import { cn } from '#/lib/utils'
import { t } from '#/copy'
import { Card } from '#/components/ui/card'

export interface HistoryEntry {
  readonly id: string
  readonly icon: IconName

  readonly title: ReactNode

  readonly badge?: ReactNode

  readonly time: string

  readonly dateTime?: string

  readonly actor?: string

  readonly actorUserId?: string | null

  readonly detail?: string

  readonly changes?: readonly FieldChange[]

  readonly related?: readonly { readonly id: string; readonly text: string }[]

  readonly link?: AuditLink | null

  readonly raw?: unknown

  readonly sentence?: string
}

export interface HistoryLoadMore {
  onClick: () => void
  busy?: boolean
}

export interface HistoryRetry {
  onClick: () => void
  label?: string
  busyLabel?: string
  busy?: boolean
}

export interface HistoryTimelineProps {
  entries: readonly HistoryEntry[]

  ariaLabel: string

  emptyMessage: string

  emptyDescription?: ReactNode
  loading?: boolean

  error?: ReactNode
  retry?: HistoryRetry
  loadMore?: HistoryLoadMore

  footer?: ReactNode

  maxHeight?: string
  className?: string
}

function RowIcon({ icon }: { icon: IconName }) {
  return <Icon name={icon} className="size-3.5" aria-hidden="true" />
}

function ChangeChip({ change }: { change: FieldChange }) {
  return (
    <div className="flex flex-wrap items-center gap-1 text-caption">
      <span className="text-fg-muted">{change.label}:</span>
      {change.kind === 'changed' ? (
        <>
          <span className="rounded bg-surface-muted px-1 py-px font-mono text-fg-muted line-through decoration-border">
            {readableChangeValue(change.from)}
          </span>
          <span aria-hidden>→</span>
          <span className="rounded bg-primary/10 px-1 py-px font-mono text-fg">
            {readableChangeValue(change.to)}
          </span>
        </>
      ) : change.kind === 'added' ? (
        <>
          <span className="sr-only">{t('projects.historyTimeline.setTo')}</span>
          <span className="rounded bg-primary/10 px-1 py-px font-mono text-fg">
            {readableChangeValue(change.to)}
          </span>
        </>
      ) : (
        <>
          <span className="rounded bg-destructive/10 px-1 py-px font-mono text-danger-text line-through decoration-destructive/40">
            {readableChangeValue(change.from)}
          </span>
          <span className="text-fg-muted">
            {t('projects.historyTimeline.removed')}
          </span>
        </>
      )}
    </div>
  )
}

function RawPayload({ value }: { value: unknown }) {
  return (
    <Collapsible className="pt-1">
      <CollapsibleTrigger className="text-caption text-fg-muted hover:text-fg">
        {t('projects.historyTimeline.rawEvent')}
      </CollapsibleTrigger>
      <CollapsiblePanel
        role="group"
        aria-label={t('projects.historyTimeline.rawEventPayload')}
      >
        <Card
          render={<pre />}
          padding="none"
          className="mt-1 overflow-x-auto rounded-md bg-surface-muted/40 p-2 font-mono text-caption leading-snug text-fg-muted"
        >
          {JSON.stringify(value, null, 2)}
        </Card>
      </CollapsiblePanel>
    </Collapsible>
  )
}

function HistoryRow({ entry, step }: { entry: HistoryEntry; step: number }) {
  const hasDetail = Boolean(entry.changes?.length || entry.related?.length)
  const hasFooter = entry.link != null || entry.raw !== undefined

  return (
    <TimelineItem step={step} render={<li />} className="ps-3">
      <TimelineIndicator>
        <RowIcon icon={entry.icon} />
      </TimelineIndicator>
      <TimelineSeparator />
      <TimelineHeader>
        <TimelineTitle
          render={<p />}
          className="flex flex-wrap items-center gap-x-1.5"
        >
          {entry.title}
          {entry.badge}
        </TimelineTitle>
        <p className="truncate text-caption text-fg-muted">
          {entry.actor ? (
            <>
              {entry.actorUserId ? (
                <Avatar
                  userId={entry.actorUserId}
                  name={entry.actor}
                  size="xs"
                  aria-hidden
                  className="mr-1 align-middle"
                />
              ) : null}
              {`${entry.actor} · `}
            </>
          ) : null}
          {entry.dateTime ? (
            <time dateTime={entry.dateTime}>{entry.time}</time>
          ) : (
            entry.time
          )}
          {entry.detail ? ` · ${entry.detail}` : null}
        </p>
      </TimelineHeader>
      {hasDetail ? (
        <TimelineContent className="mt-1 space-y-1 text-caption">
          {entry.changes?.map((change) => (
            <ChangeChip key={change.label} change={change} />
          ))}
          {entry.related?.map((related) => (
            <div
              key={related.id}
              className="flex flex-wrap items-center gap-1 text-caption text-fg-muted"
            >
              <span aria-hidden>↳</span>
              {related.text}
            </div>
          ))}
        </TimelineContent>
      ) : null}
      {hasFooter ? (
        <div className="mt-0.5 flex flex-wrap items-center gap-3">
          {entry.link ? (
            <a
              href={entry.link.href}
              className="inline-flex items-center gap-1 text-caption font-medium text-primary-text no-underline hover:underline"
            >
              {entry.link.label}
            </a>
          ) : null}
          {entry.raw !== undefined ? <RawPayload value={entry.raw} /> : null}
        </div>
      ) : null}
      {entry.sentence ? (
        <span className="sr-only">{entry.sentence}</span>
      ) : null}
    </TimelineItem>
  )
}

function HistoryTimelineSkeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn('space-y-3', className)}
      aria-busy="true"
      aria-live="polite"
      data-slot="history-timeline"
    >
      {Array.from({ length: 4 }, (_, index) => (
        <div key={index} className="flex gap-3">
          <Skeleton className="size-8 shrink-0 rounded-full" />
          <div className="flex-1 space-y-1.5 pt-1">
            <Skeleton className="h-3 w-2/3" />
            <Skeleton className="h-3 w-1/3" />
          </div>
        </div>
      ))}
    </div>
  )
}

export function HistoryTimeline({
  entries,
  ariaLabel,
  emptyMessage,
  emptyDescription,
  loading = false,
  error = null,
  retry,
  loadMore,
  footer,
  maxHeight = '24rem',
  className,
}: HistoryTimelineProps) {
  if (loading) return <HistoryTimelineSkeleton className={className} />

  if (error) {
    return (
      <div className={className} data-slot="history-timeline">
        <Notice
          tone="bad"
          title={error}
          action={
            retry ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={retry.onClick}
                disabled={retry.busy}
              >
                {retry.busy
                  ? (retry.busyLabel ?? t('common.states.retrying'))
                  : (retry.label ?? t('common.actions.tryAgain'))}
              </Button>
            ) : undefined
          }
        />
      </div>
    )
  }

  if (entries.length === 0) {
    return (
      <div className={className} data-slot="history-timeline">
        <EmptyState
          icon="clock"
          className="py-2"
          title={emptyMessage}
          description={emptyDescription}
        />
      </div>
    )
  }

  return (
    <div className={className} data-slot="history-timeline">
      {/* A capped list scrolls, and axe requires a scrollable region to be
          reachable from the keyboard when its rows hold no controls of their
          own (the record-history panel's do not). The ring is the focus
          indicator that comes with being a tab stop. */}
      <Timeline
        render={<ol />}
        value={0}
        aria-label={ariaLabel}
        tabIndex={0}
        className="m-0 list-none overflow-y-auto p-0 pr-1 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        style={{ maxHeight }}
      >
        {entries.map((entry, index) => (
          <HistoryRow key={entry.id} entry={entry} step={index + 1} />
        ))}
      </Timeline>
      {loadMore ? (
        <LoadMore
          label={ariaLabel}
          hasMore
          loading={loadMore.busy}
          onLoadMore={loadMore.onClick}
          className="pt-3"
        />
      ) : null}
      {footer !== undefined ? (
        <p className="pt-2 text-caption text-fg-muted">{footer}</p>
      ) : null}
    </div>
  )
}
