import { useMemo } from 'react'

import { SearchableSelect } from '#/components/record-picker/searchable-select'

import { t } from '#/copy'
import { Icon } from '#/components/icons'
import { Button } from '#/components/ui/button'
import { Input, Field } from '#/components/ui/input'
import { Select } from '#/components/ui/select'
import {
  decodeChartRows,
  CARTESIAN_CHART_TYPES,
  CHART_TYPES,
  HEATMAP_AGGREGATES,
  MAX_ANNOTATIONS,
  chartStringParameter,
} from '#/lib/chart-spec'
import {
  columnsForRole,
  isCategoryColumn,
  isMeasuredColumn,
  roleAvailableForType,
} from '#/lib/chart-encodings'
import { InspectorSection } from '#/components/ui/layout'
import { ChartConfigGroup } from './chart-config-group'
import type { ChartAnnotation, ChartSpec } from '#/lib/chart-spec'
import type { CanonicalDatasetSource, ResolvedDataset } from '#/lib/chart-data'
import {
  measurementSplit,
  showMeasurement,
  shownMeasurement,
} from '#/lib/measurement-split'
import { AuthoringProposal } from './authoring-proposal'
import { changeAuthoringField, changeAuthoringType } from './authoring-spec'
import { SectionHeading } from '#/components/ui/section-heading'

export interface ChartConfiguratorProps {
  source: CanonicalDatasetSource
  spec: ChartSpec
  /** Every row the chart can draw, to offer the measurements among them. */
  rows?: ResolvedDataset['rows']
  onSpecChange: (spec: ChartSpec) => void
  idPrefix?: string
}

const CHART_TYPE_GROUPS: readonly {
  key: 'lines' | 'bars' | 'spread' | 'grid'
  types: readonly ChartSpec['type'][]
}[] = [
  {
    key: 'lines',
    types: ['line', 'scatter', 'scatter_line', 'connected_scatter'],
  },
  { key: 'bars', types: ['bar', 'grouped_bar', 'stacked_bar', 'summary'] },
  { key: 'spread', types: ['histogram', 'box', 'violin', 'strip'] },
  { key: 'grid', types: ['heatmap'] },
]

const SIZE_CHART_TYPES: readonly ChartSpec['type'][] = [
  'scatter',
  'scatter_line',
  'connected_scatter',
]

function sentence(label: string): string {
  return label.charAt(0).toUpperCase() + label.slice(1)
}

function chartTypeLabel(type: ChartSpec['type']): string {
  return sentence(t(`data.chartTypes.${type}`))
}

/**
 * The chart builder's left panel: the chart type, one place to choose each
 * column, and folded groups for the extras that fit the chosen type.
 */
export function ChartConfigurator({
  source,
  spec,
  rows,
  onSpecChange,
  idPrefix = 'chart',
}: ChartConfiguratorProps) {
  const cartesian = CARTESIAN_CHART_TYPES.includes(spec.type)

  const hasStatistics = spec.transformations.some(
    (transformation) =>
      transformation.kind === 'aggregate' ||
      transformation.kind === 'normalise',
  )

  const hasOverlays = Boolean(
    spec.overlays.fit ||
    spec.overlays.errorBars ||
    spec.overlays.references?.length,
  )

  const annotationCount = (spec.display.annotations ?? []).length

  return (
    <div
      className="flex flex-col gap-4 p-3"
      aria-labelledby={`${idPrefix}-controls-title`}
    >
      <SectionHeading id={`${idPrefix}-controls-title`} className="sr-only">
        {t('data.chartConfigurator.chartConfiguration')}
      </SectionHeading>
      <InspectorSection title={t('data.chartConfigurator.chart')}>
        <div className="flex flex-col gap-2">
          <ChartTypeSelect
            spec={spec}
            source={source}
            onSpecChange={onSpecChange}
            idPrefix={idPrefix}
          />
          <AuthoringProposal source={source} onSpecChange={onSpecChange} />
        </div>
      </InspectorSection>
      <InspectorSection title={t('data.chartConfigurator.data')}>
        <MeasurementField
          source={source}
          spec={spec}
          rows={rows}
          onSpecChange={onSpecChange}
          idPrefix={idPrefix}
        />
        <AuthoringBindings
          source={source}
          spec={spec}
          onSpecChange={onSpecChange}
          idPrefix={idPrefix}
        />
        <AuthoringTypeParams
          source={source}
          spec={spec}
          onSpecChange={onSpecChange}
          idPrefix={idPrefix}
        />
      </InspectorSection>
      <div className="flex flex-col">
        {cartesian || hasStatistics ? (
          <ChartConfigGroup
            title={t('data.chartConfigurator.summarise')}
            summary={statisticsSummary(spec)}
            defaultOpen={hasStatistics}
          >
            <AuthoringStatistics
              source={source}
              spec={spec}
              onSpecChange={onSpecChange}
              idPrefix={idPrefix}
            />
          </ChartConfigGroup>
        ) : null}
        {cartesian || hasOverlays ? (
          <ChartConfigGroup
            title={t('data.chartConfigurator.linesAndBands')}
            summary={overlaySummary(spec)}
            defaultOpen={hasOverlays}
          >
            <AuthoringOverlays
              source={source}
              spec={spec}
              onSpecChange={onSpecChange}
              idPrefix={idPrefix}
            />
          </ChartConfigGroup>
        ) : null}
        {cartesian ? (
          <ChartConfigGroup
            title={t('data.chartConfigurator.annotationsTitle')}
            summary={
              annotationCount
                ? String(annotationCount)
                : t('common.states.none')
            }
            defaultOpen={annotationCount > 0}
          >
            <AuthoringAnnotations
              spec={spec}
              onSpecChange={onSpecChange}
              idPrefix={idPrefix}
            />
          </ChartConfigGroup>
        ) : null}
      </div>
    </div>
  )
}

function statisticsSummary(spec: ChartSpec): string {
  const aggregate = spec.transformations.find(
    (transformation) => transformation.kind === 'aggregate',
  )

  const normalise = spec.transformations.find(
    (transformation) => transformation.kind === 'normalise',
  )

  const parts = [
    aggregate
      ? sentence(chartStringParameter(aggregate.params.function))
      : t('data.chartConfigurator.rawRows'),
  ]

  const method = chartStringParameter(normalise?.params.method)

  if (method === 'percent_of_max')
    parts.push(t('data.chartConfigurator.percentMaximum'))

  if (method === 'z_score') parts.push(t('data.chartConfigurator.zScore'))

  return parts.join(' · ')
}

function overlaySummary(spec: ChartSpec): string {
  const parts: string[] = []

  if (spec.overlays.fit) parts.push(t('data.chartConfigurator.fit'))

  if (spec.overlays.errorBars) parts.push(t('data.chartConfigurator.errorBars'))

  if (spec.overlays.references?.length)
    parts.push(t('data.chartConfigurator.reference'))

  return parts.length ? parts.join(' · ') : t('common.states.none')
}

function ChartTypeSelect({
  source,
  spec,
  onSpecChange,
  idPrefix = 'chart',
}: ChartConfiguratorProps) {
  const numericColumns = source.columns.filter(isMeasuredColumn)

  return (
    <Field label={t('data.chartConfigurator.chartType')}>
      <Select
        id={`${idPrefix}-type`}
        value={spec.type}
        onChange={(event) => {
          const next = CHART_TYPES.find((type) => type === event.target.value)

          if (next)
            onSpecChange(changeAuthoringType(spec, numericColumns, next))
        }}
      >
        {CHART_TYPE_GROUPS.map((group) => (
          <optgroup
            key={group.key}
            label={t(`data.chartConfigurator.typeGroups.${group.key}`)}
          >
            {group.types.map((type) => (
              <option key={type} value={type}>
                {chartTypeLabel(type)}
              </option>
            ))}
          </optgroup>
        ))}
      </Select>
    </Field>
  )
}

/** Which measurement to draw, where one number column holds several. */
function MeasurementField({
  source,
  spec,
  rows,
  onSpecChange,
  idPrefix = 'chart',
}: ChartConfiguratorProps) {
  const valueId = spec.fields.y.fieldId

  const split = useMemo(
    () =>
      rows
        ? measurementSplit(source.columns, decodeChartRows(rows), valueId)
        : null,
    [source.columns, rows, valueId],
  )

  if (!split) return null

  return (
    <Field label={split.columnLabel} className="mb-3">
      <SearchableSelect
        noun="measurement"
        id={`${idPrefix}-measurement`}
        aria-label={split.columnLabel}
        value={shownMeasurement(spec, split)?.value ?? ''}
        onValueChange={(value) =>
          onSpecChange(
            showMeasurement(
              spec,
              split,
              value || null,
              source.columns.find((column) => column.id === valueId)?.label ??
                '',
            ),
          )
        }
      >
        <option value="">{t('data.chartConfigurator.allMeasurements')}</option>
        {split.groups.map((group) => (
          <option key={group.value} value={group.value}>
            {group.unit ? `${group.value} (${group.unit})` : group.value}
          </option>
        ))}
      </SearchableSelect>
    </Field>
  )
}

type BindingKey = 'x' | 'y' | 'series' | 'color' | 'size' | 'facet'

function AuthoringBindings({
  source,
  spec,
  onSpecChange,
  idPrefix = 'chart',
}: ChartConfiguratorProps) {
  const columns = source.columns
  const categoryColumns = columns.filter(isCategoryColumn)

  function setField(key: BindingKey, fieldId: string) {
    onSpecChange(changeAuthoringField(spec, columns, key, fieldId))
  }

  const showXField = spec.type !== 'histogram' && spec.type !== 'box'
  const showSeriesField = spec.type !== 'heatmap'
  const showColour = roleAvailableForType('colour', spec.type).ok
  const showSize = SIZE_CHART_TYPES.includes(spec.type)

  const yLabel =
    spec.type === 'heatmap'
      ? t('data.chartConfigurator.yDimension')
      : spec.type === 'histogram' || spec.type === 'box'
        ? t('data.chartConfigurator.measuredValue')
        : t('data.chartConfigurator.yAxis')

  const fields: {
    key: BindingKey
    label: string
    ariaLabel: string
    columns: CanonicalDatasetSource['columns']
    empty?: string
    value: string
  }[] = [
    ...(showXField
      ? [
          {
            key: 'x' as const,
            label: t('data.chartConfigurator.xAxis'),
            ariaLabel: t('data.chartConfigurator.xAxisField'),
            columns: columnsForRole('x', columns, spec.type),
            empty: t('data.chartConfigurator.noneRowIndex'),
            value: spec.fields.x?.fieldId ?? '',
          },
        ]
      : []),
    {
      key: 'y' as const,
      label: yLabel,
      ariaLabel: t('data.chartConfigurator.yAxisField'),
      columns: columnsForRole('y', columns, spec.type),
      value: spec.fields.y.fieldId,
    },
    ...(showSeriesField
      ? [
          {
            key: 'series' as const,
            label: t('data.chartConfigurator.groupBy'),
            ariaLabel: t('data.chartConfigurator.groupSeries'),
            columns: categoryColumns,
            empty: t('data.chartConfigurator.noGroups'),
            value: spec.fields.series?.fieldId ?? '',
          },
        ]
      : []),
    ...(showColour
      ? [
          {
            key: 'color' as const,
            label: t('data.chartConfigurator.colour'),
            ariaLabel: t('data.chartConfigurator.colourField'),
            columns: columnsForRole('colour', columns, spec.type),
            empty: t('data.chartConfigurator.sameColour'),
            value: spec.fields.color?.fieldId ?? '',
          },
        ]
      : []),
    ...(showSize
      ? [
          {
            key: 'size' as const,
            label: t('data.chartConfigurator.pointSize'),
            ariaLabel: t('data.chartConfigurator.pointSizeField'),
            columns: columnsForRole('size', columns, spec.type),
            empty: t('data.chartConfigurator.sameSize'),
            value: spec.fields.size?.fieldId ?? '',
          },
        ]
      : []),
    {
      key: 'facet' as const,
      label: t('data.chartConfigurator.splitInto'),
      ariaLabel: t('data.chartConfigurator.facetField'),
      columns: columnsForRole('facet', columns, spec.type),
      empty: t('data.chartConfigurator.noFacets'),
      value: spec.fields.facet?.fieldId ?? '',
    },
  ]

  return (
    <div data-chart-encoding-fields className="flex flex-col gap-3">
      {fields.map((field) => (
        <Field label={field.label} key={field.key}>
          <SearchableSelect
            noun="column"
            id={`${idPrefix}-${field.key}`}
            aria-label={field.ariaLabel}
            value={field.value}
            onValueChange={(value) => setField(field.key, value)}
          >
            {field.empty ? <option value="">{field.empty}</option> : null}
            {field.columns.map((column) => (
              <option key={column.id} value={column.id}>
                {column.label}
              </option>
            ))}
          </SearchableSelect>
        </Field>
      ))}
    </div>
  )
}

function authoringErrorColumns(
  source: CanonicalDatasetSource,
  spec: ChartSpec,
) {
  return source.columns.filter(
    (column) =>
      isMeasuredColumn(column) &&
      column.id !== spec.fields.x?.fieldId &&
      column.id !== spec.fields.y.fieldId &&
      /\b(sd|se|sem|error|ci|confidence|deviation)\b/i.test(column.label),
  )
}

function AuthoringStatistics({
  spec,
  onSpecChange,
  idPrefix,
}: ChartConfiguratorProps) {
  const aggregateTransform = spec.transformations.find(
    (transformation) => transformation.kind === 'aggregate',
  )

  const normaliseTransform = spec.transformations.find(
    (transformation) => transformation.kind === 'normalise',
  )

  function setTransformation(kind: 'aggregate' | 'normalise', value: string) {
    const others = spec.transformations.filter(
      (transformation) => transformation.kind !== kind,
    )

    if (!value) return onSpecChange({ ...spec, transformations: others })
    onSpecChange({
      ...spec,
      transformations: [
        ...others,
        kind === 'aggregate'
          ? {
              kind,
              params: {
                function: value,
                xField: spec.fields.x?.fieldId ?? null,
                yField: spec.fields.y.fieldId,
                seriesField: spec.fields.series?.fieldId ?? null,
              },
            }
          : {
              kind,
              params: {
                method: value,
                yField: spec.fields.y.fieldId,
                seriesField: spec.fields.series?.fieldId ?? null,
              },
            },
      ],
    })
  }

  return (
    <div className="flex flex-col gap-3">
      <Field label={t('data.chartConfigurator.aggregation')}>
        <Select
          id={`${idPrefix}-aggregation`}
          aria-label={t('data.chartConfigurator.ariaAggregationFunction')}
          value={chartStringParameter(aggregateTransform?.params.function)}
          onChange={(event) =>
            setTransformation('aggregate', event.target.value)
          }
        >
          <option value="">{t('data.chartConfigurator.noneRawRows')}</option>
          <option value="mean">{t('data.chartConfigurator.meanX')}</option>
          <option value="sum">{t('data.chartConfigurator.sumX')}</option>
          <option value="min">{t('data.chartConfigurator.minimumX')}</option>
          <option value="max">{t('data.chartConfigurator.maximumX')}</option>
          <option value="count">{t('data.chartConfigurator.countX')}</option>
        </Select>
      </Field>
      <Field label={t('data.chartConfigurator.normalisation')}>
        <Select
          id={`${idPrefix}-normalisation`}
          aria-label={t('data.chartConfigurator.ariaNormalisationMethod')}
          value={chartStringParameter(normaliseTransform?.params.method)}
          onChange={(event) =>
            setTransformation('normalise', event.target.value)
          }
        >
          <option value="">{t('common.states.none')}</option>
          <option value="percent_of_max">
            {t('data.chartConfigurator.percentMaximum')}
          </option>
          <option value="z_score">{t('data.chartConfigurator.zScore')}</option>
        </Select>
      </Field>
    </div>
  )
}

function changeAuthoringErrorColumn(
  spec: ChartSpec,
  columns: CanonicalDatasetSource['columns'],
  fieldId: string,
): ChartSpec {
  if (!fieldId)
    return { ...spec, overlays: { ...spec.overlays, errorBars: null } }

  const column = columns.find((candidate) => candidate.id === fieldId)

  if (!column) return spec

  return {
    ...spec,
    overlays: {
      ...spec.overlays,
      errorBars: { fieldId: column.id, basis: 'custom', multiplier: 1 },
    },
  }
}

function AuthoringOverlays({
  source,
  spec,
  onSpecChange,
  idPrefix,
}: ChartConfiguratorProps) {
  const errorColumns = authoringErrorColumns(source, spec)

  function update(patch: Partial<ChartSpec>) {
    onSpecChange({ ...spec, ...patch })
  }

  function setErrorBarColumn(fieldId: string) {
    const next = changeAuthoringErrorColumn(spec, errorColumns, fieldId)

    if (next !== spec) onSpecChange(next)
  }

  return (
    <>
      <div className="flex flex-col gap-3">
        <Field label={t('data.chartConfigurator.linearFit')}>
          <Select
            id={`${idPrefix}-fit`}
            aria-label={t('data.chartConfigurator.linearFit')}
            value={spec.overlays.fit?.method === 'ols' ? 'ols' : ''}
            onChange={(event) =>
              update({
                overlays: {
                  ...spec.overlays,
                  fit:
                    event.target.value === 'ols'
                      ? {
                          method: 'ols',
                          degree: 1,
                          showBand: true,
                          showEquation: true,
                        }
                      : null,
                },
              })
            }
          >
            <option value="">{t('common.states.none')}</option>
            <option value="ols">{t('data.chartConfigurator.olsLinear')}</option>
          </Select>
        </Field>
        <Field label={t('data.chartConfigurator.interval')}>
          <Select
            id={`${idPrefix}-error-source`}
            aria-label={t('data.chartConfigurator.ariaErrorBarInterval')}
            value={
              spec.overlays.errorBars?.source === 'computed'
                ? spec.overlays.errorBars.basis
                : spec.overlays.errorBars?.fieldId
                  ? 'field'
                  : ''
            }
            onChange={(event) => {
              const value = event.target.value

              if (!value)
                return update({
                  overlays: { ...spec.overlays, errorBars: null },
                })

              if (value === 'field') {
                const fieldId =
                  spec.overlays.errorBars?.fieldId ?? errorColumns[0]?.id

                if (fieldId) setErrorBarColumn(fieldId)

                return
              }

              if (value !== 'sd' && value !== 'sem' && value !== 'ci') return

              update({
                overlays: {
                  ...spec.overlays,
                  errorBars: {
                    source: 'computed',
                    basis: value,
                    multiplier: 1,
                    statistic: 'mean',
                  },
                },
              })
            }}
          >
            <option value="">{t('common.states.none')}</option>
            <option value="sd">{t('data.chartConfigurator.groupedSd')}</option>
            <option value="sem">
              {t('data.chartConfigurator.groupedSem')}
            </option>
            <option value="ci">
              {t('data.chartConfigurator.grouped95Ci')}
            </option>
            {errorColumns.length ? (
              <option value="field">
                {t('data.chartConfigurator.explicitField')}
              </option>
            ) : null}
          </Select>
        </Field>
        {errorColumns.length ? (
          <Field label={t('data.chartConfigurator.errorBars')}>
            <SearchableSelect
              noun="column"
              id={`${idPrefix}-error-column`}
              aria-label={t('data.chartConfigurator.ariaErrorBarColumn')}
              value={spec.overlays.errorBars?.fieldId ?? ''}
              onValueChange={(value) => setErrorBarColumn(value)}
            >
              <option value="">{t('common.states.none')}</option>
              {errorColumns.map((column) => (
                <option key={column.id} value={column.id}>
                  {column.label}
                </option>
              ))}
            </SearchableSelect>
          </Field>
        ) : null}
      </div>
      <div className="flex flex-col gap-3">
        <Field label={t('data.chartConfigurator.horizontalReference')}>
          <Input
            id={`${idPrefix}-ref-hline`}
            aria-label={t('data.chartConfigurator.horizontalReference')}
            type="number"
            step="any"
            value={
              spec.overlays.references?.find((item) => item.kind === 'hline')
                ?.value ?? ''
            }
            onChange={(event) => {
              const existing = (spec.overlays.references ?? []).filter(
                (item) => item.kind !== 'hline',
              )

              if (event.target.value === '') {
                update({
                  overlays: { ...spec.overlays, references: existing },
                })

                return
              }

              update({
                overlays: {
                  ...spec.overlays,
                  references: [
                    ...existing,
                    {
                      kind: 'hline',
                      value: Number(event.target.value),
                      label: 'reference',
                    },
                  ],
                },
              })
            }}
            placeholder={t('common.states.none')}
          />
        </Field>
      </div>
    </>
  )
}

function AuthoringTypeParams({
  source,
  spec,
  onSpecChange,
  idPrefix,
}: ChartConfiguratorProps) {
  const numericColumns = source.columns.filter(isMeasuredColumn)

  function updateHistogramParams(
    patch: Partial<NonNullable<ChartSpec['typeParams']['histogram']>>,
  ) {
    onSpecChange({
      ...spec,
      typeParams: {
        ...spec.typeParams,
        histogram: { ...spec.typeParams.histogram, ...patch },
      },
    })
  }

  function updateHeatmapParams(
    patch: Partial<NonNullable<ChartSpec['typeParams']['heatmap']>>,
  ) {
    onSpecChange({
      ...spec,
      typeParams: {
        ...spec.typeParams,
        heatmap: {
          aggregate: 'count',
          valueField: null,
          ...spec.typeParams.heatmap,
          ...patch,
        },
      },
    })
  }

  return (
    <>
      {spec.type === 'histogram' ? (
        <div className="flex flex-col gap-3">
          <Field label={t('data.chartConfigurator.bins')}>
            <Input
              id={`${idPrefix}-histogram-bins`}
              aria-label={t('data.chartConfigurator.ariaHistogramBinCount')}
              type="number"
              min={1}
              max={200}
              value={
                spec.typeParams.histogram?.binWidth !== undefined
                  ? ''
                  : (spec.typeParams.histogram?.bins ?? 10)
              }
              onChange={(event) =>
                updateHistogramParams({
                  bins: Math.max(1, Number(event.target.value) || 1),
                  binWidth: undefined,
                })
              }
            />
          </Field>
          <Field label={t('data.chartConfigurator.binWidthOverridesBins')}>
            <Input
              id={`${idPrefix}-histogram-bin-width`}
              aria-label={t('data.chartConfigurator.ariaHistogramBinWidth')}
              type="number"
              min={0}
              step="any"
              value={spec.typeParams.histogram?.binWidth ?? ''}
              onChange={(event) =>
                updateHistogramParams({
                  binWidth:
                    event.target.value === ''
                      ? undefined
                      : Number(event.target.value),
                })
              }
            />
          </Field>
        </div>
      ) : null}
      {spec.type === 'heatmap' ? (
        <div className="flex flex-col gap-3">
          <Field label={t('data.chartConfigurator.cellValue')}>
            <Select
              id={`${idPrefix}-heatmap-aggregate`}
              aria-label={t(
                'data.chartConfigurator.ariaHeatmapCellAggregation',
              )}
              value={spec.typeParams.heatmap?.aggregate ?? 'count'}
              onChange={(event) => {
                const aggregate = HEATMAP_AGGREGATES.find(
                  (candidate) => candidate === event.target.value,
                )

                if (!aggregate) return

                updateHeatmapParams(
                  aggregate === 'count'
                    ? { aggregate, valueField: null }
                    : {
                        aggregate,
                        valueField:
                          spec.typeParams.heatmap?.valueField ?? spec.fields.y,
                      },
                )
              }}
            >
              {HEATMAP_AGGREGATES.map((a) => (
                <option key={a} value={a}>
                  {a === 'count'
                    ? t('data.chartConfigurator.rowCount')
                    : t('data.chartConfigurator.valueField', { a })}
                </option>
              ))}
            </Select>
          </Field>
          {(spec.typeParams.heatmap?.aggregate ?? 'count') !== 'count' ? (
            <Field label={t('data.chartConfigurator.valueField2')}>
              <SearchableSelect
                noun="column"
                id={`${idPrefix}-heatmap-value-field`}
                aria-label={t('data.chartConfigurator.ariaHeatmapValueField')}
                value={spec.typeParams.heatmap?.valueField?.fieldId ?? ''}
                onValueChange={(value) => {
                  const column = source.columns.find(
                    (candidate) => candidate.id === value,
                  )

                  updateHeatmapParams({
                    valueField: column ? { fieldId: column.id } : null,
                  })
                }}
              >
                <option value="">
                  {t('data.chartConfigurator.selectNumericColumn')}
                </option>
                {numericColumns.map((column) => (
                  <option key={column.id} value={column.id}>
                    {column.label}
                  </option>
                ))}
              </SearchableSelect>
            </Field>
          ) : null}
          <Field label={t('data.chartConfigurator.xBins')}>
            <Input
              id={`${idPrefix}-heatmap-xbins`}
              aria-label={t('data.chartConfigurator.ariaHeatmapXBinCount')}
              type="number"
              min={2}
              max={100}
              value={spec.typeParams.heatmap?.xBins ?? 10}
              onChange={(event) =>
                updateHeatmapParams({
                  xBins: Math.max(2, Number(event.target.value) || 10),
                })
              }
            />
          </Field>
          <Field label={t('data.chartConfigurator.yBins')}>
            <Input
              id={`${idPrefix}-heatmap-ybins`}
              aria-label={t('data.chartConfigurator.ariaHeatmapYBinCount')}
              type="number"
              min={2}
              max={100}
              value={spec.typeParams.heatmap?.yBins ?? 10}
              onChange={(event) =>
                updateHeatmapParams({
                  yBins: Math.max(2, Number(event.target.value) || 10),
                })
              }
            />
          </Field>
        </div>
      ) : null}
    </>
  )
}

let annotationSequence = 0

function newAnnotationId(): string {
  annotationSequence += 1

  return `annotation-${annotationSequence}`
}

function withAnnotationIds(annotations: ChartAnnotation[]): ChartAnnotation[] {
  return annotations.map((annotation) =>
    annotation.id ? annotation : { ...annotation, id: newAnnotationId() },
  )
}

function AuthoringAnnotations({
  spec,
  onSpecChange,
  idPrefix,
}: Pick<ChartConfiguratorProps, 'spec' | 'onSpecChange' | 'idPrefix'>) {
  function setAnnotations(annotations: ChartAnnotation[]) {
    onSpecChange({
      ...spec,
      display: { ...spec.display, annotations: withAnnotationIds(annotations) },
    })
  }

  const seen = new Map<string, number>()

  const annotations = (spec.display.annotations ?? []).map((annotation) => {
    const base =
      annotation.id ?? `${annotation.label}:${annotation.x}:${annotation.y}`

    const count = seen.get(base) ?? 0
    seen.set(base, count + 1)

    return {
      annotation,
      key: annotation.id ?? (count === 0 ? base : `${base}#${count}`),
    }
  })

  return CARTESIAN_CHART_TYPES.includes(spec.type) ? (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-caption font-medium text-fg-muted">
          {t('data.chartConfigurator.annotations', {
            length: (spec.display.annotations ?? []).length,
            MAX_ANNOTATIONS,
          })}
        </p>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={(spec.display.annotations ?? []).length >= MAX_ANNOTATIONS}
          onClick={() =>
            setAnnotations([
              ...(spec.display.annotations ?? []),
              {
                id: newAnnotationId(),
                x: 0,
                y: 0,
                label: t('data.chartConfigurator.newAnnotation'),
              },
            ])
          }
        >
          <Icon name="plus" /> {t('data.chartConfigurator.addAnnotation')}
        </Button>
      </div>
      {annotations.map(({ annotation, key }, i) => (
        <div key={key} className="flex items-end gap-2">
          <Field label="X" className="w-20">
            <Input
              id={`${idPrefix}-ann-${i}-x`}
              aria-label={t('data.chartConfigurator.ariaAnnotationX', {
                value: i + 1,
              })}
              type="number"
              step="any"
              value={annotation.x}
              onChange={(event) =>
                setAnnotations(
                  (spec.display.annotations ?? []).map((a, j) =>
                    j === i ? { ...a, x: Number(event.target.value) } : a,
                  ),
                )
              }
            />
          </Field>
          <Field label="Y" className="w-20">
            <Input
              id={`${idPrefix}-ann-${i}-y`}
              aria-label={t('data.chartConfigurator.ariaAnnotationY', {
                value: i + 1,
              })}
              type="number"
              step="any"
              value={annotation.y}
              onChange={(event) =>
                setAnnotations(
                  (spec.display.annotations ?? []).map((a, j) =>
                    j === i ? { ...a, y: Number(event.target.value) } : a,
                  ),
                )
              }
            />
          </Field>
          <Field label={t('data.chartConfigurator.label')} className="flex-1">
            <Input
              id={`${idPrefix}-ann-${i}-label`}
              aria-label={t('data.chartConfigurator.ariaAnnotationLabel', {
                value: i + 1,
              })}
              value={annotation.label}
              onChange={(event) =>
                setAnnotations(
                  (spec.display.annotations ?? []).map((a, j) =>
                    j === i ? { ...a, label: event.target.value } : a,
                  ),
                )
              }
            />
          </Field>
          <Button
            type="button"
            variant="quiet"
            size="icon"
            aria-label={t('data.chartConfigurator.ariaRemoveAnnotation', {
              value: i + 1,
            })}
            onClick={() =>
              setAnnotations(
                (spec.display.annotations ?? []).filter((_, j) => j !== i),
              )
            }
          >
            <Icon name="trash" />
          </Button>
        </div>
      ))}
    </div>
  ) : null
}
