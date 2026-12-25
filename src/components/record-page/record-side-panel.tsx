'use client'

import { Link } from '@tanstack/react-router'
import type { LinkProps } from '@tanstack/react-router'

import { RecordHistoryTimeline } from '#/components/audit/record-history-timeline'
import { useRecordModelTimeline } from '#/components/models/models-data'
import { RelatedWorkPanel } from '#/components/related-work/related-work-panel'
import { Property, PropertyList } from '#/components/scientific/property-list'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { InspectorSection } from '#/components/ui/layout'
import type { RelatedWorkKind } from '#/lib/related-work'
import { mergeActivityRuns } from '#/lib/record-activity'
import type {
  ActivityDay,
  ActivityEntry,
  ActivityRun,
} from '#/lib/record-activity'
import { t } from '#/copy'

import { RecordAliases } from './record-aliases'
import { useRecordActivity } from './use-record-activity'
import { SectionHeading } from '#/components/ui/section-heading'

export interface RecordProperty {
  label: string

  value: React.ReactNode
  mono?: boolean
  wrap?: boolean
}

function isEmpty(value: React.ReactNode): boolean {
  return value === null || value === undefined || value === '' || value === '—'
}

export function RecordProperties({
  items,
  tags,
  onAddTag,
  action,
  children,
}: {
  items: readonly RecordProperty[]
  tags?: readonly string[]
  onAddTag?: () => void

  action?: React.ReactNode

  children?: React.ReactNode
}) {
  const filled = items.filter((item) => !isEmpty(item.value))
  const empty = items.filter((item) => isEmpty(item.value))

  return (
    <InspectorSection
      title={t('notebook.recordPage.properties')}
      action={action}
    >
      <PropertyList>
        {filled.map((item) => (
          <Property
            key={item.label}
            label={item.label}
            mono={item.mono}
            wrap={item.wrap}
          >
            {item.value}
          </Property>
        ))}
      </PropertyList>
      {empty.length > 0 ? (
        <details data-record-empty-fields className="group mt-2">
          <summary className="cursor-pointer list-none text-label text-fg-muted hover:text-fg [&::-webkit-details-marker]:hidden">
            {t('notebook.recordPage.emptyFields', { count: empty.length })}
          </summary>
          <PropertyList className="mt-2">
            {empty.map((item) => (
              <Property key={item.label} label={item.label}>
                <span className="font-normal text-fg-faint">
                  {t('notebook.recordPage.notSet')}
                </span>
              </Property>
            ))}
          </PropertyList>
        </details>
      ) : null}
      {children}
      {tags && (tags.length > 0 || onAddTag) ? (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {tags.map((tag) => (
            <Badge key={tag} variant="kind" className="px-2 py-0 text-caption">
              {tag}
            </Badge>
          ))}
          {onAddTag ? (
            <Button variant="quiet" size="sm" icon="plus" onClick={onAddTag}>
              {t('notebook.recordPage.addTag')}
            </Button>
          ) : null}
        </div>
      ) : null}
    </InspectorSection>
  )
}

/** The one way to edit a record's properties: a quiet button in their header. */
export function EditPropertiesButton({
  onClick,
  also,
}: {
  onClick: () => void

  /** A second thing to edit on the same record: the button then opens a menu. */
  also?: { label: string; onClick: () => void }
}) {
  if (!also)
    return (
      <Button variant="quiet" size="sm" icon="edit" onClick={onClick}>
        {t('notebook.recordPage.editProperties')}
      </Button>
    )

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="quiet" size="sm" icon="edit">
            {t('notebook.recordPage.editProperties')}
          </Button>
        }
      />
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={onClick}>
          {t('notebook.recordPage.editProperties')}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={also.onClick}>{also.label}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export const RECORD_LINKS_LIMIT = 5

export function RecordLinks({
  kind = 'record',
  id,
  exclude,
}: {
  kind?: RelatedWorkKind
  id: string
  exclude?: readonly string[]
}) {
  return (
    <RelatedWorkPanel
      kind={kind}
      id={id}
      title={t('notebook.recordPage.links')}
      exclude={exclude}
      limit={RECORD_LINKS_LIMIT}
    />
  )
}

function activityLine(entry: ActivityEntry, count = 1): string {
  const what = entry.target ? `${entry.title} · ${entry.target}` : entry.title

  const times =
    count > 1 ? ` ${t('notebook.recordPage.activityTimes', { count })}` : ''

  return [`${what}${times}`, entry.actor].filter(Boolean).join(' · ')
}

function ActivityEntryLine({
  entry,
  count = 1,
}: {
  entry: ActivityEntry
  count?: number
}) {
  return (
    <span
      className="flex min-w-0 items-baseline gap-2 text-label leading-5"
      title={`${activityLine(entry, count)} · ${entry.when}`}
    >
      <span className="min-w-0 flex-1 truncate text-fg">
        {activityLine(entry, count)}
      </span>
      <span className="shrink-0 text-fg-muted">{entry.when}</span>
    </span>
  )
}

function ActivityRunRow({ run }: { run: ActivityRun }) {
  const [first] = run.entries

  if (!first) return null

  if (run.entries.length === 1)
    return (
      <li data-record-activity-entry>
        <ActivityEntryLine entry={first} />
      </li>
    )

  return (
    <li data-record-activity-entry data-record-activity-run>
      <details className="group">
        <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
          <ActivityEntryLine entry={first} count={run.entries.length} />
        </summary>
        <ul className="mt-1 flex flex-col gap-1 border-l border-border pl-2">
          {run.entries.map((entry) => (
            <li key={entry.id} data-record-activity-entry-part>
              <ActivityEntryLine entry={entry} />
            </li>
          ))}
        </ul>
      </details>
    </li>
  )
}

export function ActivityList({
  groups,
  loading,
}: {
  groups: readonly ActivityDay[]
  loading: boolean
}) {
  if (loading)
    return (
      <p className="text-label text-fg-muted">{t('common.states.loading')}</p>
    )

  if (groups.length === 0)
    return (
      <p className="text-label text-fg-muted">
        {t('notebook.recordPage.noActivity')}
      </p>
    )

  return (
    <div data-record-activity className="flex flex-col gap-3">
      {groups.map((group) => (
        <section key={group.day} className="flex flex-col gap-1.5">
          <SectionHeading
            as="h3"
            level="small"
            className="font-medium text-fg-muted"
          >
            {group.label}
          </SectionHeading>
          <ul className="flex flex-col gap-1">
            {mergeActivityRuns(group.items).map((run) => (
              <ActivityRunRow key={run.key} run={run} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

export function RecordActivity({
  recordId,
  historyLink,
  onShowHistory,
}: {
  recordId: string

  historyLink?: LinkProps

  onShowHistory?: () => void
}) {
  const { groups, total, loading } = useRecordActivity(recordId)

  const allHistory =
    total > 0 && historyLink ? (
      <Link {...historyLink} className="text-link">
        {t('notebook.recordPage.allHistory')}
      </Link>
    ) : total > 0 && onShowHistory ? (
      <button type="button" className="text-link" onClick={onShowHistory}>
        {t('notebook.recordPage.allHistory')}
      </button>
    ) : null

  return (
    <InspectorSection
      title={t('notebook.recordPage.activity')}
      action={allHistory}
    >
      <ActivityList groups={groups} loading={loading} />
    </InspectorSection>
  )
}

export function RecordHistoryTab({ recordId }: { recordId: string }) {
  const timeline = useRecordModelTimeline(recordId)

  return (
    <RecordHistoryTimeline
      events={timeline.data ?? []}
      loading={timeline.isLoading}
      error={timeline.error}
      onRefresh={() => void timeline.refetch()}
      refreshing={timeline.isFetching}
    />
  )
}

/**
 * The side panel of every record page, in one fixed order: Properties, what
 * is particular to the kind, Label, Links, Activity. A page hands in the
 * pieces and cannot move them.
 */
export function RecordSide({
  properties,
  extra,
  label,
  links,
  activity,
  aliasRecordId,
  children,
}: {
  properties?: React.ReactNode

  /** Other names, kept with the properties. */
  aliasRecordId?: string

  /** Sections only this kind has (bookings this week, release checks...). */
  extra?: React.ReactNode
  label?: React.ReactNode
  links?: { id: string; kind?: RelatedWorkKind; exclude?: readonly string[] }
  activity?: {
    recordId: string
    historyLink?: LinkProps
    onShowHistory?: () => void
  }

  /** An activity section of the page's own, where its feed is not a record's. */
  children?: React.ReactNode
}) {
  return (
    <>
      {properties}
      {aliasRecordId ? <RecordAliases recordId={aliasRecordId} /> : null}
      {extra}
      {label}
      {links ? <RecordLinks {...links} /> : null}
      {activity ? <RecordActivity {...activity} /> : null}
      {children}
    </>
  )
}
