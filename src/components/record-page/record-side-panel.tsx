'use client'

import { Link } from '@tanstack/react-router'
import type { LinkProps } from '@tanstack/react-router'

import { RecordHistoryTimeline } from '#/components/audit/record-history-timeline'
import { useRecordModelTimeline } from '#/components/models/models-data'
import { RelatedWorkPanel } from '#/components/related-work/related-work-panel'
import { Property, PropertyList } from '#/components/scientific/property-list'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import { InspectorSection } from '#/components/ui/layout'
import type { RelatedWorkKind } from '#/lib/related-work'
import type { ActivityDay } from '#/lib/record-activity'
import { t } from '#/copy'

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
          <ul className="flex flex-col gap-1.5">
            {group.items.map((entry) => (
              <li key={entry.id} className="text-label leading-5 text-fg">
                {entry.title}
                {entry.target ? (
                  <span className="text-fg-muted"> · {entry.target}</span>
                ) : null}
                <span className="block text-fg-muted">
                  {entry.actor ? `${entry.actor} · ${entry.when}` : entry.when}
                </span>
              </li>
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
