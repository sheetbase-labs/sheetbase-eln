import { useState } from 'react'

import { notebookDataClient } from '#/lib/notebook-data'
import { useRecordKindNames } from '#/lib/record-kind-names'
import { LoadingBlock } from '#/components/ui/page-skeleton'
import type { IconName } from '#/components/icons'

import { InspectorSection } from '#/components/ui/layout'
import { RecordLink } from '#/components/scientific/record-link'
import { RowList } from '#/components/ui/row'
import { relatedKindLabel, useRelatedWork } from '#/lib/related-work'
import type { RelatedWorkItem, RelatedWorkKind } from '#/lib/related-work'
import { t } from '#/copy'

const KIND_ICON: Record<RelatedWorkKind, IconName> = {
  record: 'box',
  dataset: 'database',
  sheet: 'table',
  template: 'template',
  project: 'folder',
}

const RECORD_KIND_ICON = new Map<string, IconName>([
  ['experiment', 'flask'],
  ['sample', 'beaker'],
  ['material', 'box'],
  ['protocol_template', 'protocol'],
  ['report', 'download'],
  ['file', 'download'],
  ['notebook_template', 'template'],
])

/** A row of the shared list; a record that can't be opened has no destination. */
export type RelatedWorkRow = Omit<RelatedWorkItem, 'destination'> & {
  destination: string | null
}

export function RelatedWorkList({
  items,
  typeInMeta = false,
  limit,
}: {
  items: RelatedWorkRow[]

  typeInMeta?: boolean

  /** Show this many, with a button for the rest. */
  limit?: number
}) {
  return (
    <RowList limit={limit}>
      {items.map((item) => (
        <RecordLink
          key={`${item.kind}:${item.id}`}
          density="list"
          type={relatedKindLabel(item.kind, item.recordKind)}
          title={item.label}
          meta={item.reason}
          to={item.destination ?? undefined}
          typeInMeta={typeInMeta}
          icon={
            item.kind === 'record' && item.recordKind
              ? (RECORD_KIND_ICON.get(item.recordKind) ?? KIND_ICON.record)
              : KIND_ICON[item.kind]
          }
        />
      ))}
    </RowList>
  )
}

export function RelatedWorkPanel({
  kind,
  id,
  title = t('projects.relatedWork.title'),
  exclude,
  limit,
}: {
  kind: RelatedWorkKind
  id: string

  title?: string

  exclude?: readonly string[]

  limit?: number
}) {
  useRecordKindNames(notebookDataClient)
  const { data, isLoading } = useRelatedWork(kind, id)
  const [expanded, setExpanded] = useState(false)

  if (isLoading) {
    return (
      <InspectorSection title={title}>
        <LoadingBlock label={t('projects.relatedWork.loading')} />
      </InspectorSection>
    )
  }

  const excluded = new Set(exclude)

  const items = excluded.size
    ? data?.filter((item) => !excluded.has(item.id))
    : data

  if (!items || items.length === 0) return null

  const folded = limit !== undefined && !expanded && items.length > limit

  return (
    <InspectorSection
      title={title}
      action={
        folded ? (
          <button
            type="button"
            className="text-link"
            onClick={() => setExpanded(true)}
          >
            {t('projects.relatedWork.showAll', { count: items.length })}
          </button>
        ) : undefined
      }
    >
      <RelatedWorkList
        items={folded ? items.slice(0, limit) : items}
        typeInMeta={limit !== undefined}
      />
    </InspectorSection>
  )
}
