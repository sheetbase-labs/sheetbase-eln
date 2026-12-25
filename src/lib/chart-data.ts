import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'

import { keepsFirstSeriesLook } from './chart-series-style'

import { createDataClient } from './data-client'
import type { DataClient } from './data-client'
import {
  censoredSubstitute,
  DEFAULT_CENSORED_POLICY,
  limitColumnLabel,
  limitNote,
  limitNoteText,
  parseCensored,
} from './censored-value'
import type { CensoredPolicy, LimitNote } from './censored-value'
import { queryDatasetVersionRows } from './dataset-product'
import type { DatasetRowInput, DatasetVersionWire } from './dataset-product'
import { toBlock } from './notebook-data'
import type { BlockWire, NotebookBlock } from './notebook-data'
import {
  chartSpecReferencedFieldIds,
  chartUnitSymbol,
  inNumberOrder,
  materialiseChart,
  materialiseFacetedCharts,
} from './chart-spec'
import { CHART_ROW_ID_KEY } from './visualisation-pipeline'
import { fetchChartSheetData } from './chart-sheet-source'
import { fetchActiveDatasetFlags, filterRowsByFlags } from './dataset-flags'
import type { DatasetValueFlag } from './dataset-flags'
import type {
  ChartColumn,
  ChartSpec,
  DatasetRef,
  FacetedChart,
  FrozenChart,
  MaterialisedChart,
} from './chart-spec'

export const SCI_ANALYSIS_ROW_LIMIT = 100_000

const ROW_PAGE_SIZE = 1000

export const sciDataClient = createDataClient()

export const chartQueryKeys = {
  dataset: (datasetId: string) => ['sci-dataset', datasetId] as const,
  versionRows: (datasetVersionId: string) =>
    ['sci-dataset-version-rows', datasetVersionId] as const,
}

interface DatasetResourceWire {
  id: string
  workspace_id: string
  schema_version_id: string
  name: string
  lifecycle: 'active' | 'archived'
  revision: number | string
}

interface SchemaVersionNumberWire {
  id: string
  version: number
}

interface DatasetVersionFieldWire {
  field_id: string
  label: string
  logical_type: string
  quantity: unknown
}

export interface CanonicalDatasetSource {
  datasetId: string
  name: string
  workspaceId: string

  schemaVersionId: string
  schemaVersionNumber: number
  revision: number
  columns: ChartColumn[]
}

export function toCanonicalDatasetSource(dataset: {
  id: string
  name?: string
  workspace_id?: string
  schema_version_id?: string
  schema_version_number?: number | null
  schema_version?: number
  revision?: number | string
  columns: Array<{
    id: string
    label: string
    logical_type: string
    unit?: unknown
  }>
}): CanonicalDatasetSource {
  return {
    datasetId: dataset.id,
    name: dataset.name ?? dataset.id,
    workspaceId: dataset.workspace_id ?? '',
    schemaVersionId: dataset.schema_version_id ?? '',
    schemaVersionNumber:
      dataset.schema_version_number ?? dataset.schema_version ?? 1,
    revision: Number(dataset.revision),
    columns: dataset.columns.map((c) => ({
      id: c.id,
      label: c.label,
      logicalType: c.logical_type,
      unit: c.unit,
    })),
  }
}

export interface ResolvedDataset {
  source: CanonicalDatasetSource
  rows: DatasetRowInput[]

  truncated: boolean
  totalCount: number

  flags?: DatasetValueFlag[]

  /** How results at a limit (such as <LOD) were counted, per column. */
  limits?: LimitNote[]
}

/**
 * A number column with a text column named "<label> limit" beside it holds
 * results at a limit: the number is the limit and the text its sign. Charts and
 * statistics count those rows under the policy and say so.
 */
export function applyLimitColumns(
  dataset: ResolvedDataset,
  policy: CensoredPolicy = DEFAULT_CENSORED_POLICY,
): ResolvedDataset {
  const { columns } = dataset.source
  const pairs: Array<{ id: string; label: string; qualifierId: string }> = []

  for (const column of columns) {
    if (column.logicalType !== 'decimal' && column.logicalType !== 'integer')
      continue

    const partner = columns.find(
      (other) =>
        other.logicalType === 'text' &&
        other.label === limitColumnLabel(column.label),
    )

    if (partner)
      pairs.push({
        id: column.id,
        label: column.label,
        qualifierId: partner.id,
      })
  }

  if (pairs.length === 0) return dataset
  const limits: LimitNote[] = []
  const counted = new Map<string, number>()

  const rows = dataset.rows.map((row) => {
    const next = { ...row }

    for (const pair of pairs) {
      const sign = parseCensored(
        `${String(row[pair.qualifierId] ?? '')}${String(row[pair.id] ?? '')}`,
      )

      if (sign === null) continue
      next[pair.id] = censoredSubstitute(sign, policy)
      counted.set(pair.id, (counted.get(pair.id) ?? 0) + 1)
    }

    return next
  })

  for (const pair of pairs) {
    const censored = counted.get(pair.id) ?? 0

    if (censored === 0) continue

    // Every result counts, including a limit given by its label alone.
    const total = dataset.rows.filter(
      (row) =>
        (row[pair.id] !== null && row[pair.id] !== undefined) ||
        parseCensored(`${String(row[pair.qualifierId] ?? '')}`) !== null,
    ).length

    limits.push(
      limitNote(
        pair.label,
        censored,
        Math.max(total, censored),
        policy,
        pair.id,
      ),
    )
  }

  return { ...dataset, rows, limits: [...(dataset.limits ?? []), ...limits] }
}

export async function fetchCanonicalDataset(
  client: DataClient,
  datasetId: string,
  datasetVersionId?: string,
): Promise<CanonicalDatasetSource | null> {
  const datasets = await client.list<DatasetResourceWire>(
    'datasets',
    `?id=eq.${encodeURIComponent(datasetId)}${datasetVersionId ? '' : '&lifecycle=eq.active'}&limit=1`,
  )

  const dataset = datasets.at(0)

  if (!dataset) return null

  if (datasetVersionId) {
    const versions = await client.list<DatasetVersionWire>(
      'dataset_versions',
      `?id=eq.${encodeURIComponent(datasetVersionId)}&dataset_id=eq.${encodeURIComponent(datasetId)}&limit=1`,
    )

    const version = versions.at(0)

    if (!version || version.dataset_id !== datasetId) return null
    dataset.schema_version_id = version.schema_version_id
    dataset.revision = version.source_dataset_revision
  }

  const [fields, versions] = await Promise.all([
    client.list<DatasetVersionFieldWire>(
      'dataset_schema_version_fields',
      `?schema_version_id=eq.${encodeURIComponent(dataset.schema_version_id)}&lifecycle=eq.active&order=display_order.asc`,
    ),
    client.list<SchemaVersionNumberWire>(
      'dataset_schema_versions',
      `?id=eq.${encodeURIComponent(dataset.schema_version_id)}&select=id,version&limit=1`,
    ),
  ])

  const pinnedSchemaVersion = versions.find(
    (v) => v.id === dataset.schema_version_id,
  )

  return {
    datasetId: dataset.id,
    name: dataset.name,
    workspaceId: dataset.workspace_id,
    schemaVersionId: dataset.schema_version_id,
    schemaVersionNumber:
      pinnedSchemaVersion === undefined ? 1 : pinnedSchemaVersion.version,
    revision: Number(dataset.revision),
    columns: fields.map((f) => ({
      id: f.field_id,
      label: f.label,
      logicalType: f.logical_type,
      unit: f.quantity,
    })),
  }
}

async function fetchRowsPaged(
  fetchPage: (
    limit: number,
    offset: number,
  ) => Promise<{
    rows: ResolvedDataset['rows']
    totalCount: number
    datasetRevision?: number
  }>,
): Promise<{
  rows: ResolvedDataset['rows']
  totalCount: number
  truncated: boolean
  datasetRevision?: number
}> {
  const first = await fetchPage(ROW_PAGE_SIZE, 0)
  const totalCount = first.totalCount
  const rows = [...first.rows]
  let offset = rows.length

  while (offset < Math.min(totalCount, SCI_ANALYSIS_ROW_LIMIT)) {
    const page = await fetchPage(
      Math.min(ROW_PAGE_SIZE, SCI_ANALYSIS_ROW_LIMIT - offset),
      offset,
    )

    if (
      page.rows.length === 0 ||
      page.totalCount !== totalCount ||
      page.datasetRevision !== first.datasetRevision
    )
      throw new Error('Dataset changed while paging; reload before analysing')
    rows.push(...page.rows)
    offset = rows.length
  }

  return {
    rows,
    totalCount,
    truncated: totalCount > SCI_ANALYSIS_ROW_LIMIT,
    datasetRevision: first.datasetRevision,
  }
}

export async function fetchDatasetRows(
  client: DataClient,
  datasetId: string,
): Promise<{
  rows: ResolvedDataset['rows']
  totalCount: number
  truncated: boolean
  datasetRevision?: number
}> {
  return fetchRowsPaged((limit, offset) =>
    client
      .rpc<{
        rows: Array<{
          rowId: string
          revision: number
          values: DatasetRowInput
        }>
        totalCount: number
        datasetRevision: number
      }>('query_dataset_rows', {
        p_dataset_id: datasetId,
        p_query: {},
        p_limit: limit,
        p_offset: offset,
      })
      .then((result) => ({
        rows: result.rows.map((row) => ({
          ...row.values,
          [CHART_ROW_ID_KEY]: row.rowId,
        })),
        totalCount: result.totalCount,
        datasetRevision: result.datasetRevision,
      })),
  )
}

export async function resolveChartDataset(
  client: DataClient,
  spec: ChartSpec | null | undefined,
): Promise<ResolvedDataset | null> {
  if (!spec || spec.datasets.length === 0) return null

  return resolveDatasetRef(client, spec.datasets[0])
}

async function fetchLiveDatasetSnapshot(
  client: DataClient,
  datasetId: string,
  flags: Awaited<ReturnType<typeof fetchActiveDatasetFlags>>,
) {
  const [paged, currentFlags, current] = await Promise.all([
    fetchDatasetRows(client, datasetId),
    fetchActiveDatasetFlags(client, datasetId),
    fetchCanonicalDataset(client, datasetId),
  ])

  return { flags, paged, currentFlags, current }
}

async function resolveSheetRef(
  client: DataClient,
  sheetInstanceId: string,
): Promise<ResolvedDataset | null> {
  const sheet = await fetchChartSheetData(client, sheetInstanceId)

  if (!sheet) return null

  return {
    source: {
      datasetId: sheet.source.sheetInstanceId,
      name: sheet.source.name,
      workspaceId: '',
      schemaVersionId: '',
      schemaVersionNumber: 1,
      revision: sheet.source.revision,
      columns: sheet.source.columns,
    },
    rows: sheet.rows,
    truncated: sheet.rows.length > SCI_ANALYSIS_ROW_LIMIT,
    totalCount: sheet.rows.length,
    flags: [],
    limits: sheet.limits,
  }
}

export async function resolveDatasetRef(
  client: DataClient,
  ref: DatasetRef,
): Promise<ResolvedDataset | null> {
  const resolved = await resolveDatasetRefRaw(client, ref)

  return resolved ? applyLimitColumns(resolved) : null
}

async function resolveDatasetRefRaw(
  client: DataClient,
  ref: DatasetRef,
): Promise<ResolvedDataset | null> {
  if (ref.sourceKind === 'sheet') return resolveSheetRef(client, ref.datasetId)

  const source = await fetchCanonicalDataset(
    client,
    ref.datasetId,
    ref.datasetVersionId,
  )

  if (!source) return null

  if (ref.datasetVersionId) {
    const paged = await fetchDatasetVersionRows(client, ref.datasetVersionId)

    return { source, ...paged, flags: [] }
  }

  const flags = await fetchActiveDatasetFlags(client, source.datasetId)

  const { paged, currentFlags, current } = await fetchLiveDatasetSnapshot(
    client,
    source.datasetId,
    flags,
  )

  if (
    !current ||
    current.revision !== source.revision ||
    paged.datasetRevision !== source.revision ||
    current.schemaVersionId !== source.schemaVersionId ||
    JSON.stringify(current.columns) !== JSON.stringify(source.columns) ||
    JSON.stringify([...flags].sort((a, b) => a.id.localeCompare(b.id))) !==
      JSON.stringify([...currentFlags].sort((a, b) => a.id.localeCompare(b.id)))
  )
    throw new Error('Dataset changed while loading; reload before analysing')

  return { source, ...paged, flags }
}

export async function fetchDatasetVersionRows(
  client: DataClient,
  datasetVersionId: string,
): Promise<{
  rows: ResolvedDataset['rows']
  totalCount: number
  truncated: boolean
}> {
  return fetchRowsPaged((limit, offset) =>
    queryDatasetVersionRows(client, datasetVersionId, limit, offset).then(
      (page) => ({
        rows: page.rows.map((row) => ({
          ...row.values,
          [CHART_ROW_ID_KEY]: row.rowId,
        })),
        totalCount: page.totalCount,
      }),
    ),
  )
}

export function chartUsedFieldIds(spec: ChartSpec): string[] {
  return [
    ...new Set([
      ...Object.values(spec.fields).flatMap((binding) =>
        binding ? [binding.fieldId] : [],
      ),
      ...chartSpecReferencedFieldIds(spec),
    ]),
  ]
}

export function materialiseLiveChart(
  spec: ChartSpec,
  dataset: ResolvedDataset | null,
  firstSeriesLook = false,
): MaterialisedChart {
  if (!dataset) {
    return {
      state: { kind: 'missing_dataset' },
      columns: [],
      rows: [],
      series: [],
      xLabel: spec.display.axes.x.label ?? 'x',
      yLabel: spec.display.axes.y.label ?? 'y',
      xUnit: spec.display.axes.x.unit,
      yUnit: spec.display.axes.y.unit,
      droppedPoints: 0,
    }
  }

  if (dataset.truncated) {
    return {
      state: {
        kind: 'dataset_too_large',
        rowCount: dataset.totalCount,
        limit: SCI_ANALYSIS_ROW_LIMIT,
      },
      columns: [],
      rows: [],
      series: [],
      xLabel: spec.display.axes.x.label ?? 'x',
      yLabel: spec.display.axes.y.label ?? 'y',
      xUnit: spec.display.axes.x.unit,
      yUnit: spec.display.axes.y.unit,
      droppedPoints: 0,
    }
  }

  const rows = filterRowsByFlags(
    dataset.rows,
    dataset.flags ?? [],
    chartUsedFieldIds(spec),
  )

  const chart = materialiseChart(
    spec,
    dataset.source.columns,
    rows,
    firstSeriesLook,
  )

  const used = new Set(chartUsedFieldIds(spec))

  const limitNotes = (dataset.limits ?? [])
    .filter((note) => note.fieldId !== undefined && used.has(note.fieldId))
    .map(limitNoteText)

  return limitNotes.length > 0 ? { ...chart, limitNotes } : chart
}

/** The stored series, in the order the same chart has when it is live. */
function frozenSeries<Series extends { identifier: string }>(
  frozen: FrozenChart,
  series: Series[],
): Series[] {
  return keepsFirstSeriesLook(frozen)
    ? series
    : inNumberOrder(
        series.map((item): [string, Series] => [item.identifier, item]),
      ).map(([, item]) => item)
}

export function materialiseFrozenChart(frozen: FrozenChart): MaterialisedChart {
  const columns: ChartColumn[] = frozen.data.columns.map((c) => ({
    id: c.fieldId,
    label: c.label,
    logicalType: c.logicalType,
    unit: c.unit,
  }))

  const series = frozenSeries(frozen, frozen.data.series).map((s) => ({
    identifier: s.identifier,
    label: s.label,
    color: s.color,
    points: s.points,
  }))

  return {
    state: { kind: 'ok' },
    columns,
    rows: frozen.data.rows,
    series,
    droppedPoints: series.reduce(
      (acc, s) => acc + s.points.filter((p) => p.y === null).length,
      0,
    ),
    xLabel: columns[0]?.label ?? 'x',
    yLabel: columns[1]?.label ?? 'y',
    xUnit: chartUnitSymbol(columns[0]?.unit),
    yUnit: chartUnitSymbol(columns[1]?.unit),
    firstSeriesLook: keepsFirstSeriesLook(frozen),
  }
}

export function frozenPinsDatasetVersion(frozen: FrozenChart): string | null {
  const versionId = z
    .string()
    .min(1)
    .safeParse(frozen.datasetProvenance[0]?.datasetVersionId)

  return versionId.success ? versionId.data : null
}

export function reconstructFrozenVisualisation(input: {
  spec: ChartSpec
  frozen: FrozenChart
  rows: ResolvedDataset['rows']
  flags?: DatasetValueFlag[]
}) {
  const columns: ChartColumn[] = input.frozen.data.columns.map((column) => ({
    id: column.fieldId,
    label: column.label,
    logicalType: column.logicalType,
    unit: column.unit,
  }))

  const rows = filterRowsByFlags(
    input.rows,
    input.flags ?? [],
    chartUsedFieldIds(input.spec),
  )

  const firstLook = keepsFirstSeriesLook(input.frozen)
  const chart = materialiseChart(input.spec, columns, rows, firstLook)

  if (!input.spec.fields.facet) return { chart, facets: null }
  const facets = materialiseFacetedCharts(input.spec, columns, rows, firstLook)

  return { chart, facets }
}

export function materialiseFrozenFacets(
  frozen: FrozenChart,
): { panels: FacetedChart[]; total: number } | null {
  const facets = frozen.data.facets

  if (!facets || facets.length === 0) return null
  const base = materialiseFrozenChart(frozen)

  return {
    total: frozen.data.facetsTotal ?? facets.length,
    panels: facets.map((facet) => ({
      value: facet.value,
      chart: { ...base, series: frozenSeries(frozen, facet.series) },
    })),
  }
}

export async function fetchFrozenAnalysisRows(
  client: DataClient,
  datasetVersionId: string,
  expectedRowCount: number,
  exclusionPolicy?: 'include_flagged' | 'exclude_bound_fields',
): Promise<{
  rows: ResolvedDataset['rows']
  totalCount: number
  matchesProvenance: boolean
  flags: DatasetValueFlag[]
}> {
  if (expectedRowCount > SCI_ANALYSIS_ROW_LIMIT) {
    throw new Error(
      `Dataset Version holds ${expectedRowCount} rows, above the ${SCI_ANALYSIS_ROW_LIMIT}-row reconstruction ceiling`,
    )
  }

  const paged = await fetchRowsPaged((limit, offset) =>
    queryDatasetVersionRows(client, datasetVersionId, limit, offset).then(
      (page) => ({
        rows: page.rows.map((row) => ({
          ...row.values,
          [CHART_ROW_ID_KEY]: row.rowId,
        })),
        totalCount: page.totalCount,
      }),
    ),
  )

  return {
    rows: paged.rows,
    totalCount: paged.totalCount,
    flags:
      exclusionPolicy === 'exclude_bound_fields'
        ? await client.rpc<DatasetValueFlag[]>(
            'analysis_dataset_version_flags',
            {
              p_dataset_version_id: datasetVersionId,
            },
          )
        : [],
    matchesProvenance:
      !paged.truncated && paged.totalCount === expectedRowCount,
  }
}

export function useLiveChartDataset(spec: ChartSpec | null | undefined) {
  const datasetId = spec?.datasets[0]?.datasetId ?? ''
  const datasetVersionId = spec?.datasets[0]?.datasetVersionId ?? null
  const sourceKind = spec?.datasets[0]?.sourceKind

  const datasetQuery = useQuery({
    queryKey: [
      chartQueryKeys.dataset(datasetId),
      spec?.filters.length ?? 0,
      datasetVersionId,
      ...(sourceKind ? [sourceKind] : []),
    ],
    queryFn: () => resolveChartDataset(sciDataClient, spec),
    enabled: Boolean(datasetId),
  })

  return { datasetQuery }
}

export function useFrozenPinnedRows(frozen: FrozenChart | null) {
  const versionId = frozen ? frozenPinsDatasetVersion(frozen) : null
  const expected = frozen?.datasetProvenance[0]?.rowCount ?? 0

  const query = useQuery({
    queryKey: [
      ...chartQueryKeys.versionRows(versionId ?? ''),
      expected,
      frozen?.exclusionPolicy,
    ],
    queryFn: () =>
      fetchFrozenAnalysisRows(
        sciDataClient,
        versionId!,
        expected,
        frozen?.exclusionPolicy,
      ),
    enabled: Boolean(versionId),
  })

  return query
}

export interface FreezeChartArgs {
  blockId: string
  expectedVersion: number
}

export async function freezeChart(
  client: DataClient,
  args: FreezeChartArgs,
): Promise<NotebookBlock> {
  const row = await client.rpc<BlockWire>('freeze_chart', {
    p_block_id: args.blockId,
    p_expected_version: args.expectedVersion,
  })

  return toBlock(row)
}

export interface UnfreezeChartArgs {
  blockId: string
  expectedVersion: number
}

export async function unfreezeChart(
  client: DataClient,
  args: UnfreezeChartArgs,
): Promise<NotebookBlock> {
  const row = await client.rpc<BlockWire>('unfreeze_chart', {
    p_block_id: args.blockId,
    p_expected_version: args.expectedVersion,
  })

  return toBlock(row)
}
