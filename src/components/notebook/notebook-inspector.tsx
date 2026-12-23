import { t } from '#/copy'
import * as React from 'react'
import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'

import {
  EmptyHint,
  InspectorSection,
  InspectorSectionStack,
} from '#/components/record'
import { Notice } from '#/components/ui/alert'
import { ObjectLink } from '#/components/ui/object-link'
import { fetchDatasetLinkTargets } from '#/lib/dataset-link-targets'
import { notebookDataClient } from '#/lib/notebook-data'
import { OverflowTabs } from '#/components/ui/overflow-tabs'
import { TabsRoot, TabsPanel } from '#/components/ui/tabs'
import { cn } from '#/lib/utils'
import { DescriptionList } from '#/components/ui/layout'

export type NotebookInspectorTab = 'properties' | 'comments' | 'history'

export interface NotebookInspectorCellValue {
  display: string | null
  unit?: string | null

  note?: string | null
}

export type NotebookInspectorValidationState =
  'valid' | 'warning' | 'error' | 'unknown'

export interface NotebookInspectorCellValidation {
  state: NotebookInspectorValidationState
  headline?: string | null
  detail?: string | null

  rule?: string | null
}

export interface NotebookInspectorProvenance {
  dataset?: {
    label: string

    datasetId?: string | null
    rowLabel?: string | null
  } | null
  instrument?: string | null
  capturedAt?: string | null
  enteredBy?: string | null
  editedAt?: string | null
}

export interface NotebookInspectorColumn {
  field?: string | null
  type?: string | null
  unit?: string | null
  validation?: string | null
  required?: boolean | null
  source?: string | null
}

export interface NotebookInspectorCellFacts {
  subject?: string | null
  value: NotebookInspectorCellValue
  validation?: NotebookInspectorCellValidation | null
  provenance?: NotebookInspectorProvenance | null
  column?: NotebookInspectorColumn | null
}

function ProvenanceSection({
  provenance,
}: {
  provenance: NotebookInspectorProvenance | null
}) {
  const known =
    provenance &&
    (provenance.dataset ||
      provenance.instrument ||
      provenance.capturedAt ||
      provenance.enteredBy ||
      provenance.editedAt)

  // A cell with no known source says nothing about it.
  if (!provenance || !known) return null

  const dataset = provenance.dataset

  return (
    <InspectorSection title={t('notebook.notebookInspector.title')}>
      <DescriptionList
        labelWidth={112}
        hideEmpty
        items={[
          [
            t('notebook.notebookInspector.label'),
            dataset ? <SourceFact dataset={dataset} /> : undefined,
          ],
          [
            t('notebook.notebookInspector.instrumentLabel'),
            provenance.instrument ?? undefined,
          ],
          [
            t('notebook.notebookInspector.capturedLabel'),
            provenance.capturedAt ?? undefined,
          ],
          [
            t('notebook.notebookInspector.enteredByLabel'),
            provenance.enteredBy ?? undefined,
          ],
          [
            t('notebook.notebookInspector.editedLabel'),
            provenance.editedAt ?? undefined,
          ],
        ]}
      />
    </InspectorSection>
  )
}

function ColumnSection({ column }: { column: NotebookInspectorColumn | null }) {
  if (!column) {
    return (
      <InspectorSection title={t('notebook.notebookInspector.columnTitle')}>
        <EmptyHint>{t('notebook.notebookInspector.thisCellHasNo')}</EmptyHint>
      </InspectorSection>
    )
  }

  return (
    <InspectorSection title={t('notebook.notebookInspector.columnTitle')}>
      <DescriptionList
        labelWidth={112}
        hideEmpty
        items={[
          [
            t('notebook.notebookInspector.fieldLabel'),
            column.field ?? undefined,
          ],
          [t('notebook.notebookInspector.typeLabel'), column.type ?? undefined],
          [t('notebook.notebookInspector.unitLabel'), column.unit ?? undefined],
          [
            t('notebook.notebookInspector.validationLabel'),
            column.validation ?? undefined,
          ],
          [
            t('common.states.required'),
            column.required === null || column.required === undefined
              ? undefined
              : column.required
                ? t('notebook.notebookInspector.yes')
                : 'No',
          ],
          [
            t('notebook.notebookInspector.sourceLabel'),
            column.source ?? undefined,
          ],
        ]}
      />
    </InspectorSection>
  )
}

const VALIDATION_PRESENTATION = {
  valid: {
    tone: 'info',
    title: t('notebook.notebookInspector.validTitle'),
  },
  unknown: {
    tone: 'info',
    title: t('notebook.notebookInspector.validationNotEvaluatedTitle'),
  },
  warning: {
    tone: 'warn',
    title: t('notebook.notebookInspector.validationIssueTitle'),
  },
  error: {
    tone: 'bad',
    title: t('notebook.notebookInspector.validationIssueTitle'),
  },
} satisfies Record<
  NotebookInspectorValidationState,
  { tone: React.ComponentProps<typeof Notice>['tone']; title: string }
>

function ValidationSection({
  validation,
  actions,
}: {
  validation: NotebookInspectorCellValidation | null
  actions?: React.ReactNode
}) {
  if (!validation && !actions) return null
  const presentation = VALIDATION_PRESENTATION[validation?.state ?? 'unknown']

  return (
    <InspectorSection title={t('notebook.notebookInspector.validationLabel')}>
      {validation ? (
        <Notice
          tone={presentation.tone}
          title={validation.headline ?? presentation.title}
        >
          {validation.detail || validation.rule || null}
        </Notice>
      ) : null}
      {actions ? (
        <div className="mt-2 flex flex-wrap gap-2">{actions}</div>
      ) : null}
    </InspectorSection>
  )
}

export function NotebookCellProperties({
  cell,
  actions,
}: {
  cell: NotebookInspectorCellFacts | null
  actions?: React.ReactNode
}) {
  if (!cell) {
    return (
      <EmptyHint>
        {t('notebook.notebookInspector.nothingIsSelectedChoose')}
      </EmptyHint>
    )
  }

  return (
    <InspectorSectionStack>
      <InspectorSection
        title={t('notebook.notebookInspector.selectedCellTitle')}
      >
        {cell.subject ? (
          <p className="mb-1 text-caption text-fg-muted">{cell.subject}</p>
        ) : null}
        <p className="text-section">
          {cell.value.display ?? (
            <span className="text-fg-muted">
              {t('notebook.notebookInspector.noValueRecorded')}
            </span>
          )}
          {cell.value.display && cell.value.unit ? (
            <span className="ml-1 text-caption font-normal text-fg-muted">
              {cell.value.unit}
            </span>
          ) : null}
        </p>
        {cell.value.note ? (
          <p className="mt-1 text-caption text-fg-muted">{cell.value.note}</p>
        ) : null}
      </InspectorSection>
      <ValidationSection
        validation={cell.validation ?? null}
        actions={actions}
      />
      <ProvenanceSection provenance={cell.provenance ?? null} />
      <ColumnSection column={cell.column ?? null} />
    </InspectorSectionStack>
  )
}

export interface NotebookInspectorProps {
  cell?: NotebookInspectorCellFacts | null

  actions?: React.ReactNode

  comments?: React.ReactNode

  history?: React.ReactNode
  commentsCount?: number
  historyCount?: number
  defaultTab?: NotebookInspectorTab
  className?: string
}

export function NotebookInspector({
  cell = null,
  actions,
  comments,
  history,
  commentsCount,
  historyCount,
  defaultTab = 'properties',
  className,
}: NotebookInspectorProps) {
  const [activeTab, setActiveTab] =
    React.useState<NotebookInspectorTab>(defaultTab)

  return (
    <div
      aria-label={t('notebook.notebookInspector.ariaLabel')}
      className={cn('flex flex-col', className)}
    >
      <TabsRoot
        value={activeTab}
        onValueChange={(next) =>
          setActiveTab(
            z.enum(['properties', 'comments', 'history']).parse(next),
          )
        }
        className="flex flex-col gap-0"
      >
        <div className="flex border-b border-border px-4">
          <OverflowTabs
            items={[
              {
                value: 'properties',
                label: t('notebook.notebookInspector.properties'),
              },
              {
                value: 'comments',
                label: t('notebook.notebookInspector.comments'),
                count: commentsCount,
              },
              {
                value: 'history',
                label: t('notebook.notebookInspector.history'),
                count: historyCount,
              },
            ]}
            value={activeTab}
            onValueChange={(next) =>
              setActiveTab(
                z.enum(['properties', 'comments', 'history']).parse(next),
              )
            }
          />
        </div>
        <TabsPanel value="properties" className="px-4 py-4">
          <NotebookCellProperties cell={cell} actions={actions} />
        </TabsPanel>
        <TabsPanel value="comments" className="px-4 py-4">
          {comments ?? (
            <EmptyHint>
              {t('notebook.notebookInspector.commentsAreNotAvailable')}
            </EmptyHint>
          )}
        </TabsPanel>
        <TabsPanel value="history" className="px-4 py-4">
          {history ?? (
            <EmptyHint>
              {t('notebook.notebookInspector.historyIsNotAvailable')}
            </EmptyHint>
          )}
        </TabsPanel>
      </TabsRoot>
    </div>
  )
}

function SourceFact({
  dataset,
}: {
  dataset: NonNullable<NotebookInspectorProvenance['dataset']>
}) {
  if (dataset.datasetId)
    return (
      <DatasetSource
        datasetId={dataset.datasetId}
        label={dataset.label}
        rowLabel={dataset.rowLabel ?? null}
      />
    )

  return (
    <>
      {dataset.label}
      {dataset.rowLabel
        ? ` ${t('notebook.notebookInspector.rowLabel', { label: dataset.rowLabel })}`
        : null}
    </>
  )
}

function DatasetSource({
  datasetId,
  label,
  rowLabel,
}: {
  datasetId: string
  label: string
  rowLabel: string | null
}) {
  const target = useQuery({
    queryKey: ['dataset-link-target', datasetId],
    queryFn: async () =>
      (await fetchDatasetLinkTargets(notebookDataClient, [datasetId])).get(
        datasetId,
      ) ?? null,
  })

  const dataset = target.data
  const internal = (text: string) => UUID.test(text)
  const identifier = dataset?.display_id ?? (internal(label) ? null : label)

  return (
    <span className="inline-flex flex-wrap items-baseline justify-end gap-x-1.5">
      <ObjectLink kind="dataset" id={datasetId} identifier={identifier}>
        {identifier ? undefined : t('notebook.notebookInspector.datasetSource')}
      </ObjectLink>
      {dataset ? <span className="text-fg-muted">{dataset.name}</span> : null}
      {rowLabel && !internal(rowLabel) ? (
        <span>
          {t('notebook.notebookInspector.rowLabel', { label: rowLabel })}
        </span>
      ) : null}
    </span>
  )
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
