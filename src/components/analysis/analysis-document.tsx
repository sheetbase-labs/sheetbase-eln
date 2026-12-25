import { SearchableSelect } from '#/components/record-picker/searchable-select'
import { useMemo, useState } from 'react'

import { z } from 'zod'
import { t } from '#/copy'
import { analysisTabItems, isAnalysisTab } from './analysis-tabs'
import type { AnalysisTab as Tab } from './analysis-tabs'
import { Button } from '#/components/ui/button'
import { Field } from '#/components/ui/input'
import { InspectorSection, Muted } from '#/components/ui/layout'
import { Status } from '#/components/ui/status'
import { Tabs } from '#/components/ui/tabs'
import { ChartRenderer } from '#/components/viz/chart-renderer'
import { axisTitle, chartTitle, numericColumns } from '#/lib/analysis-charts'
import { describeAnalysisChange } from '#/lib/analysis-versions'
import type { AnalysisVersionWire } from '#/lib/analysis-versions'
import { materialiseLiveChart, chartUsedFieldIds } from '#/lib/chart-data'
import type { ResolvedDataset } from '#/lib/chart-data'
import { limitNoteText } from '#/lib/censored-value'
import type { ChartColumn, ChartSpec } from '#/lib/chart-spec'
import type { DatasetCellInput } from '#/lib/dataset-product'
import { CHART_ROW_ID_KEY } from '#/lib/visualisation-pipeline'
import { cn } from '#/lib/utils'
import { formatDate } from '#/lib/format-date'
import {
  Table,
  TableBody,
  TableBox,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
import { SectionHeading } from '#/components/ui/section-heading'
import { Card } from '#/components/ui/card'

function usedFieldIds(spec: ChartSpec): string[] {
  return chartUsedFieldIds(spec)
}

/** Where a column is drawn: grouping the points, along X, or in a chart. */
function roles(columnId: string, charts: readonly ChartSpec[]): string[] {
  const found: string[] = []
  const first = charts.at(0)

  if (first?.fields.series?.fieldId === columnId)
    found.push(t('data.analysisDocument.roleGroups'))

  if (first?.fields.x?.fieldId === columnId)
    found.push(t('data.analysisDocument.xAxis'))
  charts.forEach((chart, i) => {
    if (chart.fields.y.fieldId === columnId)
      found.push(
        charts.length === 1
          ? t('data.analysisDocument.yAxis')
          : t('data.analysisDocument.roleChart', { value: i + 1 }),
      )
  })

  return found
}

function glyph(column: ChartColumn): string {
  return ['integer', 'decimal', 'quantity', 'number'].includes(
    column.logicalType,
  )
    ? '#'
    : 'Aa'
}

function cellText(value: DatasetCellInput): string {
  if (value === null || value === undefined) return ''
  const text = z.string().safeParse(value).data

  if (text !== undefined) return text
  const flag = z.boolean().safeParse(value).data

  if (flag !== undefined) return String(flag)
  const stored = z.number().safeParse(value).data

  if (stored !== undefined) return String(stored)

  return JSON.stringify(value)
}

export function FieldsPane({
  dataset,
  charts,
}: {
  dataset: ResolvedDataset | null
  charts: readonly ChartSpec[]
}) {
  const columns = dataset?.source.columns ?? []

  return (
    <aside
      aria-label={t('data.analysisDocument.ariaSourceFields')}
      className="flex w-[220px] shrink-0 flex-col gap-3 overflow-auto border-r border-border px-3 py-3 max-lg:hidden"
    >
      <section>
        <SectionHeading level="small" className="mb-1">
          {t('data.analysisDocument.source')}
        </SectionHeading>
        <p className="m-0 text-body">
          {dataset?.source.name ?? t('data.analysisDocument.noDataset')}
        </p>
        <Muted>
          {dataset
            ? t('data.analysisDocument.rowsSchemaV', {
                count: dataset.totalCount,
                version: dataset.source.schemaVersionNumber,
              })
            : t('data.analysisDocument.sourceDatasetAvailable')}
        </Muted>
        {dataset?.limits?.map((note) => (
          <Muted key={note.column}>{limitNoteText(note)}</Muted>
        ))}
      </section>
      <section>
        <SectionHeading level="small" className="mb-1">
          {t('data.analysisDocument.fields')}
        </SectionHeading>
        {columns.length === 0 ? (
          <Muted>{t('data.analysisDocument.noFields')}</Muted>
        ) : (
          <ul className="m-0 flex list-none flex-col p-0">
            {columns.map((column) => {
              const used = roles(column.id, charts)

              return (
                <li
                  key={column.id}
                  className={cn(
                    'flex items-center gap-2 rounded-sm px-1.5 py-1 text-label',
                    used.length > 0 && 'bg-accent-subtle',
                  )}
                >
                  <span className="w-4 text-fg-muted" aria-hidden>
                    {glyph(column)}
                  </span>
                  <span
                    className="min-w-0 flex-1 truncate"
                    title={axisTitle(column)}
                  >
                    {axisTitle(column)}
                  </span>
                  <span className="shrink-0 text-fg-muted">
                    {used.join(' · ')}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </aside>
  )
}

export function ChartStack({
  charts,
  selected,
  onSelect,
  dataset,
  loading,
  title,
  onAdd,
}: {
  charts: readonly ChartSpec[]
  selected: number
  onSelect: (index: number) => void
  dataset: ResolvedDataset | null
  loading: boolean
  title: string

  onAdd: (() => void) | null
}) {
  const entries = charts.map((spec, index) => ({
    spec,
    index,
    key: `${chartTitle(spec)}:${index}`,
  }))

  // One chart takes the height the page has; several stack at a fixed height.
  const single = entries.length === 1

  return (
    <div
      className={cn('flex flex-col gap-3', single && 'min-h-[22rem] flex-1')}
    >
      {entries.map(({ spec, index: i, key }) => {
        const materialised = materialiseLiveChart(spec, dataset)

        return (
          <Card
            key={key}
            padding="none"
            tone="plain"
            role="group"
            aria-label={t('data.analysisDocument.ariaChart', { value: i + 1 })}
            tabIndex={0}
            onClick={() => onSelect(i)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') onSelect(i)
            }}
            className={cn(
              'rounded-md border p-3',
              single && 'flex min-h-0 flex-1 flex-col',
              i === selected ? 'border-accent' : 'border-border',
            )}
          >
            <div className="mb-1 flex items-center justify-between gap-2">
              <SectionHeading level="small">
                {single ? chartTitle(spec) : `${i + 1} · ${chartTitle(spec)}`}
              </SectionHeading>
            </div>
            <ChartRenderer
              title={title}
              hideTitle
              spec={spec}
              materialised={materialised}
              frozen={null}
              loading={loading}
              plotHeight={320}
              fillPlot={single}
              className="rounded-none border-0 bg-transparent shadow-none"
              showTableAlternative={false}
            />
          </Card>
        )
      })}
      {onAdd ? (
        <div>
          <Button onClick={onAdd}>{t('data.analysisDocument.addChart')}</Button>
        </div>
      ) : null}
    </div>
  )
}

export function ChartSettings({
  charts,
  selected,
  columns,
  editable,
  onYChange,
  onRemove,
}: {
  charts: readonly ChartSpec[]
  selected: number
  columns: readonly ChartColumn[]
  editable: boolean
  onYChange: (columnId: string) => void
  onRemove: (() => void) | null
}) {
  const spec = charts.at(selected)

  if (!spec) return null
  const x = columns.find((c) => c.id === spec.fields.x?.fieldId)
  const references = spec.overlays.references ?? []

  return (
    <InspectorSection
      title={
        charts.length === 1
          ? chartTitle(spec)
          : t('data.analysisDocument.chart', {
              value: selected + 1,
              value2: chartTitle(spec),
            })
      }
    >
      <div className="flex flex-col gap-2">
        <Field
          label={t('data.analysisDocument.xAxis')}
          hint={t('data.analysisDocument.sharedEveryChart')}
        >
          <p className="m-0 text-body">
            {x
              ? axisTitle(x)
              : (spec.display.axes.x.label ?? t('common.states.none'))}
          </p>
        </Field>
        <Field label={t('data.analysisDocument.yAxis')}>
          <SearchableSelect
            noun="column"
            value={spec.fields.y.fieldId}
            disabled={!editable}
            onValueChange={(value) => onYChange(value)}
          >
            {numericColumns(columns).map((c) => (
              <option key={c.id} value={c.id}>
                {axisTitle(c)}
              </option>
            ))}
          </SearchableSelect>
        </Field>
        <Field label={t('data.analysisDocument.referenceLine')}>
          {references.length === 0 ? (
            <Muted>{t('common.states.none')}</Muted>
          ) : (
            <ul className="m-0 list-none p-0 text-body">
              {references.map((r, i) => (
                <li key={i}>
                  {'label' in r && r.label
                    ? r.label
                    : `${r.kind}${'value' in r ? ` at ${r.value}` : ''}`}
                </li>
              ))}
            </ul>
          )}
        </Field>
        {onRemove && editable ? (
          <div>
            <Button onClick={onRemove}>
              {t('data.analysisDocument.removeChart')}
            </Button>
          </div>
        ) : null}
      </div>
    </InspectorSection>
  )
}

export function AnalysisTabs({
  charts,
  dataset,
  diagnostics,
  version,
  updatedAt,
  earlier = [],
  savedCharts = charts,
  onRestore,
}: {
  charts: readonly ChartSpec[]
  dataset: ResolvedDataset | null
  diagnostics: React.ReactNode
  version: number
  updatedAt: string

  earlier?: readonly AnalysisVersionWire[]

  savedCharts?: readonly ChartSpec[]

  onRestore?: (charts: ChartSpec[]) => void
}) {
  const [tab, setTab] = useState<Tab>('data')

  return (
    <div className="flex min-w-0 flex-col">
      <Tabs
        mode="state"
        label={t('data.analysisDocument.analysisDetail')}
        value={tab}
        onValueChange={(next) => {
          if (isAnalysisTab(next)) setTab(next)
        }}
        items={analysisTabItems(dataset?.rows.length ?? 0, version)}
      />
      <AnalysisPanel
        tab={tab}
        charts={charts}
        dataset={dataset}
        diagnostics={diagnostics}
        version={version}
        updatedAt={updatedAt}
        earlier={earlier}
        savedCharts={savedCharts}
        onRestore={onRestore}
      />
    </div>
  )
}

/** The rows an analysis read, with the ones left out and why. */
export function AnalysisRows({
  dataset,
  fieldIds,
}: {
  dataset: ResolvedDataset | null
  fieldIds: readonly string[]
}) {
  const used = new Set(fieldIds)

  const columns = (dataset?.source.columns ?? []).filter((c) => used.has(c.id))

  const rows = dataset?.rows ?? []

  const rowEntries = rows.map((row, index) => ({
    row,
    key: z.string().safeParse(row[CHART_ROW_ID_KEY]).data ?? `row ${index}`,
  }))

  const flagFor = (row: ResolvedDataset['rows'][number]) => {
    const rowId = z.string().safeParse(row[CHART_ROW_ID_KEY]).data

    return rowId === undefined
      ? undefined
      : (dataset?.flags ?? []).find(
          (f) => f.rowId === rowId && used.has(f.fieldId),
        )
  }

  if (rows.length === 0)
    return <Muted>{t('data.analysisDocument.noRows')}</Muted>

  return (
    <TableBox>
      <Table>
        <TableHeader>
          <TableRow>
            {columns.map((c) => (
              <TableHead key={c.id}>{axisTitle(c)}</TableHead>
            ))}
            <TableHead>{t('data.analysisDocument.inCriteria')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rowEntries.map(({ row, key }) => {
            const flag = flagFor(row)

            return (
              <TableRow key={key} className={cn(flag && 'text-fg-muted')}>
                {columns.map((c) => (
                  <TableCell key={c.id}>{cellText(row[c.id])}</TableCell>
                ))}
                <TableCell className="whitespace-normal">
                  {flag
                    ? t('data.analysisDocument.excludedValueFlagged', {
                        reason: flag.reason,
                      })
                    : t('data.analysisDocument.included')}
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </TableBox>
  )
}

/** The body of one of the analysis tabs: data, diagnostics or versions. */
export function AnalysisPanel({
  tab,
  charts,
  dataset,
  diagnostics,
  version,
  updatedAt,
  earlier = [],
  savedCharts = charts,
  onRestore,
}: {
  tab: Tab
  charts: readonly ChartSpec[]
  dataset: ResolvedDataset | null
  diagnostics: React.ReactNode
  version: number
  updatedAt: string

  earlier?: readonly AnalysisVersionWire[]

  savedCharts?: readonly ChartSpec[]

  onRestore?: (charts: ChartSpec[]) => void
}) {
  const used = useMemo(() => charts.flatMap(usedFieldIds), [charts])

  return (
    <div className="py-2">
      {tab === 'data' ? (
        <AnalysisRows dataset={dataset} fieldIds={used} />
      ) : tab === 'diagnostics' ? (
        diagnostics
      ) : (
        <ul className="m-0 flex list-none flex-col gap-1 p-0 text-label">
          <li className="flex flex-wrap items-center gap-2">
            <Status tone="progress">
              {t('data.analysisDocument.current')}
            </Status>
            <span>
              {t('data.analysisDocument.versionSaved', {
                version,
                value: formatDate(updatedAt),
              })}
            </span>
            {earlier[0] ? (
              <span className="text-fg-muted">
                {describeAnalysisChange(earlier[0].charts, savedCharts)}
              </span>
            ) : null}
          </li>
          {earlier.map((entry, index) => (
            <li
              key={entry.version}
              className="flex flex-wrap items-center gap-2 border-t border-border pt-1"
            >
              <span className="font-mono">
                {t('data.analysisDocument.versionLabel', {
                  version: entry.version,
                })}
              </span>
              <span>
                {t('data.analysisDocument.savedOn', {
                  date: formatDate(entry.saved_at),
                })}
              </span>
              <span className="text-fg-muted">
                {describeAnalysisChange(
                  earlier[index + 1]?.charts ?? null,
                  entry.charts,
                )}
              </span>
              {onRestore ? (
                <button
                  type="button"
                  className="text-link underline"
                  onClick={() => onRestore(entry.charts)}
                >
                  {t('data.analysisDocument.restoreNewVersion')}
                </button>
              ) : null}
            </li>
          ))}
          {earlier.length === 0 ? (
            <li className="text-fg-muted">
              {t('data.analysisDocument.earlierSavesYetEach')}
            </li>
          ) : null}
        </ul>
      )}
    </div>
  )
}
