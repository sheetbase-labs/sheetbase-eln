import { t } from '#/copy'
import { Icon } from '#/components/icons'

import { StatusBadge } from '#/components/scientific/status-badge'
import { cn } from '#/lib/utils'
import {
  formatPropertyValue,
  isScientificRecordKind,
  summariseProperties,
} from '#/lib/scientific-records'
import type {
  PropertySummaryEntry,
  RecordFieldDefinition,
} from '#/lib/scientific-records'
import type { NotebookRecord } from '#/lib/notebook-data'
import { SectionHeading } from '#/components/ui/section-heading'
import { DescriptionList } from '#/components/ui/layout'

const KIND_DOMAIN = {
  sample: 'sample',
  material: 'material',
  protocol_template: 'protocol',
} as const

const KIND_LABEL = {
  sample: t('notebook.scientificRecordSummary.sample'),
  material: t('notebook.scientificRecordSummary.material'),
  protocol_template: t('notebook.scientificRecordSummary.protocol'),
} as const

export interface ScientificRecordSummaryProps {
  record: NotebookRecord
  fieldDefinitions: RecordFieldDefinition[]
  linkedCounts?: { label: string; count: number }[]
  loading?: boolean
  className?: string
}

export function ScientificRecordSummary({
  record,
  fieldDefinitions,
  linkedCounts,
  loading,
  className,
}: ScientificRecordSummaryProps) {
  const kind = isScientificRecordKind(record.kind) ? record.kind : null

  const entries = kind
    ? summariseProperties(kind, record.properties, fieldDefinitions)
    : []

  return (
    <div className={cn('space-y-4', className)}>
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <span className="font-mono text-caption text-fg-muted">
            {record.identifier}
          </span>
          {record.archivedAt ? (
            <span className="inline-flex items-center gap-1 text-caption text-fg-muted">
              <Icon name="archive" size={12} />{' '}
              {t('notebook.scientificRecordSummary.archived')}
            </span>
          ) : null}
        </div>
        <SectionHeading as="h3" level="group">
          {record.title}
        </SectionHeading>
        {kind ? (
          <StatusBadge
            status={record.status}
            domain={KIND_DOMAIN[kind]}
            size="sm"
          />
        ) : null}
      </div>

      <section>
        <SectionHeading
          as="h4"
          level="small"
          className="mb-2 font-medium text-fg-muted"
        >
          {kind
            ? t('notebook.scientificRecordSummary.kindProperties', {
                kind: KIND_LABEL[kind],
              })
            : t('notebook.scientificRecordSummary.properties')}
        </SectionHeading>
        {loading ? (
          <p className="text-body text-fg-muted">
            {t('notebook.scientificRecordSummary.loadingProperties')}
          </p>
        ) : entries.length === 0 ? (
          <p className="text-body text-fg-muted">
            {t('notebook.scientificRecordSummary.noPropertiesDefined')}
          </p>
        ) : (
          <DescriptionList
            className="gap-y-1.5 text-body"
            items={entries.map(propertyItem)}
          />
        )}
      </section>

      {linkedCounts && linkedCounts.length > 0 ? (
        <section>
          <SectionHeading
            as="h4"
            level="small"
            className="mb-2 font-medium text-fg-muted"
          >
            {t('notebook.scientificRecordSummary.linkedRecords')}
          </SectionHeading>
          <ul className="space-y-1">
            {linkedCounts.map((c) => (
              <li
                key={c.label}
                className="flex items-center justify-between text-body"
              >
                <span className="text-fg-muted">{c.label}</span>
                <span className="font-medium">{c.count}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}

function propertyItem(
  entry: PropertySummaryEntry,
): [React.ReactNode, React.ReactNode] {
  return [
    entry.label,
    <span
      key={entry.fieldName}
      className={cn(entry.orphaned && 'text-fg-muted')}
    >
      {formatPropertyValue(entry)}
      {entry.orphaned ? (
        <span
          className="ml-1 text-caption"
          title={t('notebook.scientificRecordSummary.title')}
        >
          ⚠
        </span>
      ) : null}
    </span>,
  ]
}
