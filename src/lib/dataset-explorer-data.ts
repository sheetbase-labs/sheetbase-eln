import { z } from 'zod'
import { toJson } from '#/lib/json'

import { createDataClient } from './data-client'
import type { DataClient } from './data-client'
import {
  fetchScientificDependencies,
  fetchScientificFormulas,
} from './scientific-sheet-data'
import type {
  FormulaDefinitionWire,
  FormulaDependencyWire,
  ScientificColumnWire,
  ScientificRowWire,
  ScientificTableWire,
  ScientificValues,
} from './scientific-sheet-data'
import type {
  DatasetSchemaFieldWire,
  DatasetSchemaRelationshipWire,
  DatasetSchemaWire,
} from './dataset-schema-data'
import { fetchDatasetSchemaFields } from './dataset-schema-data'
import { CHART_SPEC_VERSION } from './chart-spec'
import type { ChartSpec, ChartType } from './chart-spec'
import type { RegistryFilterValue } from './registry'
import {
  measurementSplit,
  openingMeasurement,
  showMeasurement,
} from './measurement-split'
import {
  modelFieldUnitSchema,
  modelFieldValidationSchema,
} from './model-fields'

export const DATASET_MAX_FILTERS = 8
export const DATASET_MAX_TRANSFORMATIONS = 4
export const DATASET_MAX_PAGE_SIZE = 100
export const DATASET_PAGE_SIZES = [25, 50, 100] as const
export const DATASET_DEFAULT_PAGE_SIZE = 50

export const DATASET_QUERY_HARD_LIMIT = 5000

export const datasetExplorerDataClient = createDataClient()

export const datasetExplorerQueryKeys = {
  summaries: (includeArchived = false) =>
    ['dataset-explorer-summaries', includeArchived] as const,

  lifecycle: (datasetId: string) =>
    ['dataset-explorer-dataset-lifecycle', datasetId] as const,
  rows: (datasetId: string, queryId: string) =>
    ['dataset-explorer-rows', datasetId, queryId] as const,
  rowCount: (datasetId: string, queryId: string) =>
    ['dataset-explorer-row-count', datasetId, queryId] as const,
  schemaFields: (schemaId: string) =>
    ['dataset-explorer-schema-fields', schemaId] as const,
  relationships: ['dataset-explorer-relationships'] as const,
  lineage: (datasetId: string) =>
    ['dataset-explorer-lineage', datasetId] as const,
  links: (recordId: string) => ['dataset-explorer-links', recordId] as const,
  versions: (datasetId: string) =>
    ['dataset-explorer-versions', datasetId] as const,
  dependencies: (datasetId: string) =>
    ['dataset-explorer-dependencies', datasetId] as const,
  schemaContext: (schemaVersionId: string) =>
    ['dataset-explorer-schema-context', schemaVersionId] as const,
}

export interface CanonicalDatasetWire extends ScientificTableWire {
  workspace_id?: string

  display_id?: string | null
  schema_version_id?: string
  description?: string | null
  revision?: number
  schema_definition_id?: string | null
  schema_version_number?: number | null
}

interface DatasetResourceWire {
  id: string
  display_id?: string | null
  workspace_id: string
  schema_version_id: string
  name: string
  description: string | null
  lifecycle: 'active' | 'archived'
  revision: number
}

interface DatasetVersionFieldWire {
  field_id: string
  schema_version_id: string
  key: string
  label: string
  logical_type: ScientificColumnWire['logical_type']
  nullable: boolean
  quantity: unknown
  validation: unknown
  lifecycle: 'active' | 'retired'
  display_order: number
}

export async function fetchDatasetLifecycleById(
  client: DataClient = datasetExplorerDataClient,
  datasetId: string,
): Promise<'active' | 'archived' | 'retired' | null> {
  const rows = await client.list<{
    lifecycle: 'active' | 'archived' | 'retired'
  }>('datasets', `?id=eq.${encodeURIComponent(datasetId)}&select=lifecycle`)

  return rows.at(0)?.lifecycle ?? null
}

export interface DatasetDeepLinkSelectionInput {
  datasets: ReadonlyArray<{ id: string }>

  requestedDatasetId: string | null

  requestedLifecycle: 'active' | 'archived' | 'retired' | null | undefined

  summariesLoaded: boolean
}

export interface DatasetDeepLinkSelection {
  selectedDatasetId: string | null

  flipToArchived: boolean
}

export function resolveDatasetDeepLinkSelection({
  datasets,
  requestedDatasetId,
  requestedLifecycle,
  summariesLoaded,
}: DatasetDeepLinkSelectionInput): DatasetDeepLinkSelection {
  if (!requestedDatasetId) {
    return {
      selectedDatasetId: datasets.at(0)?.id ?? null,
      flipToArchived: false,
    }
  }

  if (datasets.some((dataset) => dataset.id === requestedDatasetId)) {
    return { selectedDatasetId: requestedDatasetId, flipToArchived: false }
  }

  if (!summariesLoaded) {
    return { selectedDatasetId: null, flipToArchived: false }
  }

  if (requestedLifecycle === undefined) {
    return { selectedDatasetId: null, flipToArchived: false }
  }

  if (requestedLifecycle === null) {
    return {
      selectedDatasetId: datasets.at(0)?.id ?? null,
      flipToArchived: false,
    }
  }

  if (requestedLifecycle !== 'active') {
    return { selectedDatasetId: null, flipToArchived: true }
  }

  return {
    selectedDatasetId: datasets.at(0)?.id ?? null,
    flipToArchived: false,
  }
}

function inChunks(ids: string[], size = 10): string[][] {
  const out: string[][] = []

  for (let i = 0; i < ids.length; i += size)
    out.push(ids.slice(i, i + size).map(encodeURIComponent))

  return out
}

export async function fetchDatasetSummaries(
  client: DataClient = datasetExplorerDataClient,
  options: { includeArchived?: boolean } = {},
): Promise<CanonicalDatasetWire[]> {
  const lifecycleFilter = options.includeArchived ? '' : 'lifecycle=eq.active&'

  const datasets = await client.list<DatasetResourceWire>(
    'datasets',
    `?${lifecycleFilter}order=created_at.desc`,
  )

  const versionIds = [
    ...new Set(datasets.map((item) => item.schema_version_id)),
  ]

  const fields = (
    await Promise.all(
      inChunks(versionIds).map((ids) =>
        client.list<DatasetVersionFieldWire>(
          'dataset_schema_version_fields',
          `?schema_version_id=in.(${ids.join(',')})&lifecycle=eq.active&order=display_order.asc`,
        ),
      ),
    )
  ).flat()

  const versions = (
    await Promise.all(
      inChunks(versionIds).map((ids) =>
        client.list<{
          id: string
          schema_id: string
          version: number
        }>(
          'dataset_schema_versions',
          `?id=in.(${ids.join(',')})&select=id,schema_id,version`,
        ),
      ),
    )
  ).flat()

  const definitionIds = [...new Set(versions.map((item) => item.schema_id))]

  const definitions = (
    await Promise.all(
      inChunks(definitionIds).map((ids) =>
        client.list<{ id: string; name: string; key: string }>(
          'dataset_schema_definitions',
          `?id=in.(${ids.join(',')})&select=id,name,key`,
        ),
      ),
    )
  ).flat()

  const versionById = new Map(versions.map((item) => [item.id, item]))
  const definitionById = new Map(definitions.map((item) => [item.id, item]))

  return datasets.map((dataset) => {
    const version = versionById.get(dataset.schema_version_id)

    const definition = version
      ? definitionById.get(version.schema_id)
      : undefined

    return {
      ...dataset,
      resource_name: '',
      schema_version: version?.version ?? 1,
      schema_definition_id: version?.schema_id ?? null,
      schema_version_number: version?.version ?? null,
      dataset_schema_id: version?.schema_id ?? null,
      record_id: undefined,
      dataset_schema: definition
        ? {
            id: definition.id,
            slug: definition.key,
            name: definition.name,
            revision: version?.version ?? 1,
            status: 'published',
            latest_published_revision: version?.version ?? null,
          }
        : null,
      columns: fields
        .filter(
          (field) => field.schema_version_id === dataset.schema_version_id,
        )
        .map((field) => ({
          id: field.field_id,
          field_name: field.field_id,
          label: field.label,
          display_order: field.display_order,
          logical_type: field.logical_type,
          nullable: field.nullable,
          unit: modelFieldUnitSchema.nullable().parse(field.quantity),
          validation: modelFieldValidationSchema.parse(field.validation),
          width: null,
          options: [],
        })),
    }
  })
}

export interface DatasetRowQuery {
  pageIndex: number
  pageSize: number

  sorting: Array<{ id: string; desc: boolean }>

  filters: RegistryFilterValue[]
}

interface DatasetRowRpcQuery {
  filters: Array<
    Pick<RegistryFilterValue, 'fieldId' | 'operator'> & {
      value: RegistryFilterValue['values'][number]
    }
  >
  sort?: { fieldId: string; direction: 'desc' | 'asc' }
}

export interface DatasetRowPage {
  rows: ScientificRowWire[]

  totalCount: number
}

export function buildDatasetRowQuery(
  query: DatasetRowQuery,
  columns: readonly ScientificColumnWire[],
): string {
  const fields = new Set(columns.map((column) => column.field_name))
  const limit = Math.min(Math.max(1, query.pageSize), DATASET_MAX_PAGE_SIZE)
  const offset = Math.max(0, query.pageIndex) * limit
  const parts: string[] = ['select=*']

  if (query.sorting.length > 0) {
    const sorting = query.sorting.map((sort) => {
      if (!fields.has(sort.id))
        throw new Error(`Unsupported dataset sort field: ${sort.id}`)

      return `${encodeURIComponent(sort.id)}.${sort.desc ? 'desc' : 'asc'}`
    })

    if (!query.sorting.some((sort) => sort.id === 'id')) sorting.push('id.asc')
    parts.push(`order=${sorting.join(',')}`)
  } else {
    parts.push('order=created_at.asc,id.asc')
  }

  for (const filter of query.filters.slice(0, DATASET_MAX_FILTERS)) {
    if (
      !fields.has(filter.fieldId) ||
      filter.operator !== 'eq' ||
      filter.values.length !== 1
    ) {
      throw new Error(
        `Unsupported dataset filter: ${filter.fieldId}/${filter.operator}`,
      )
    }

    const value = filter.values[0]

    if (value === '') continue
    parts.push(
      `${encodeURIComponent(filter.fieldId)}=eq.${encodeURIComponent(String(value))}`,
    )
  }

  parts.push(`limit=${limit}`, `offset=${offset}`)

  return `?${parts.join('&')}`
}

export async function fetchDatasetRowPage(
  client: DataClient,
  table: CanonicalDatasetWire,
  query: DatasetRowQuery,
  includeCount = true,
): Promise<DatasetRowPage> {
  const fieldIds = new Set(table.columns.map((field) => field.id))

  for (const filter of query.filters.slice(0, DATASET_MAX_FILTERS)) {
    if (!fieldIds.has(filter.fieldId) || filter.values.length !== 1)
      throw new Error(`Unsupported dataset filter: ${filter.fieldId}`)
  }

  const sort = query.sorting.at(0)

  if (sort && !fieldIds.has(sort.id))
    throw new Error(`Unsupported dataset sort field: ${sort.id}`)
  const limit = Math.min(Math.max(1, query.pageSize), DATASET_MAX_PAGE_SIZE)

  const filters = query.filters.slice(0, DATASET_MAX_FILTERS).map((filter) => ({
    fieldId: filter.fieldId,
    operator: filter.operator,
    value: filter.values[0],
  }))

  const rowQuery: DatasetRowRpcQuery = { filters }

  if (sort)
    rowQuery.sort = { fieldId: sort.id, direction: sort.desc ? 'desc' : 'asc' }

  const result = await client.rpc<{
    rows: Array<{
      rowId: string
      revision: number
      values: ScientificValues
    }>
    totalCount: number
  }>('query_dataset_rows', {
    p_dataset_id: table.id,
    p_query: toJson(rowQuery),
    p_limit: limit,
    p_offset: Math.max(0, query.pageIndex) * limit,
  })

  return {
    rows: result.rows.map((row) => ({
      id: row.rowId,
      version: row.revision,
      ...row.values,
    })),
    totalCount: includeCount ? result.totalCount : 0,
  }
}

export function getNextDatasetPageParam(
  lastPage: DatasetRowPage,
  pages: DatasetRowPage[],
  pageSize: number,
): number | undefined {
  const loaded = pages.reduce((count, page) => count + page.rows.length, 0)
  const total = pages[0]?.totalCount ?? 0

  return lastPage.rows.length < pageSize || loaded >= total
    ? undefined
    : pages.length
}

export interface DatasetSchemaDetail {
  schema: DatasetSchemaWire | null
  fields: DatasetSchemaFieldWire[]
}

export async function fetchDatasetSchemaDetail(
  client: DataClient,
  table: ScientificTableWire,
): Promise<DatasetSchemaDetail> {
  const schemaId = table.dataset_schema_id ?? null

  if (!schemaId) return { schema: null, fields: [] }

  const [fields, schemas] = await Promise.all([
    fetchDatasetSchemaFields(client, schemaId),
    client.list<DatasetSchemaWire>(
      'dataset_schemas',
      `?id=eq.${encodeURIComponent(schemaId)}&limit=1`,
    ),
  ])

  return { schema: schemas[0] ?? null, fields }
}

export async function fetchDatasetRelationshipsFor(
  client: DataClient,
  schemaId: string | null,
): Promise<DatasetSchemaRelationshipWire[]> {
  if (!schemaId) return []

  const filter = `or=(source_schema_id.eq.${encodeURIComponent(schemaId)},target_schema_id.eq.${encodeURIComponent(schemaId)})`

  return client.list<DatasetSchemaRelationshipWire>(
    'dataset_schema_relationships',
    `?lifecycle=eq.active&${filter}&order=created_at.asc`,
  )
}

export interface DatasetLineage {
  formulas: FormulaDefinitionWire[]
  dependencies: FormulaDependencyWire[]
}

export async function fetchDatasetLineage(
  client: DataClient,
  datasetId: string,
): Promise<DatasetLineage> {
  const [formulas, dependencies] = await Promise.all([
    fetchScientificFormulas(client, datasetId),
    fetchScientificDependencies(client, datasetId),
  ])

  return { formulas, dependencies }
}

export type DatasetDensity = 'comfortable' | 'compact'

export interface DatasetViewSpec {
  query: DatasetRowQuery

  hiddenFields: string[]
  density: DatasetDensity
}

export interface DatasetSavedView {
  id: string
  name: string
  datasetId: string
  spec: DatasetViewSpec
  updatedAt?: string
}

export interface DatasetSavedViewStore {
  list: (datasetId: string) => DatasetSavedView[]
  save: (view: DatasetSavedView) => DatasetSavedView
  remove: (datasetId: string, id: string) => void
}

export function datasetSavedViewStorageKey(
  workspaceId: string,
  userId: string,
): string {
  return ['sheetbase-dataset-views-v1', workspaceId, userId]
    .map(encodeURIComponent)
    .join(':')
}

const savedViewScalarSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),

  z.literal(Infinity),
  z.literal(-Infinity),
])

const savedViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  datasetId: z.string(),
  spec: z.object({
    query: z.object({
      pageIndex: z.number().refine(Number.isInteger).nonnegative(),
      pageSize: z.number().refine(Number.isInteger).positive(),
      sorting: z.array(z.object({ id: z.string(), desc: z.boolean() })),
      filters: z.array(
        z.object({
          fieldId: z.string(),
          operator: z.literal('eq'),
          values: z.array(savedViewScalarSchema),
        }),
      ),
    }),
    hiddenFields: z.array(z.string()),
    density: z.enum(['comfortable', 'compact']),
  }),
})

function isDatasetSavedView(value: unknown): value is DatasetSavedView {
  return savedViewSchema.safeParse(value).success
}

export function sanitizeDatasetView(
  view: DatasetSavedView,
  columns: ScientificColumnWire[],
): DatasetSavedView {
  const fieldNames = new Set(columns.map((c) => c.field_name))

  const sorting = view.spec.query.sorting
    .filter((s) => fieldNames.has(s.id))
    .slice(0, 4)

  const filters = view.spec.query.filters
    .filter(
      (f) =>
        fieldNames.has(f.fieldId) && f.operator === 'eq' && f.values[0] !== '',
    )
    .slice(0, DATASET_MAX_FILTERS)

  const hiddenFields = view.spec.hiddenFields.filter((f) => fieldNames.has(f))

  const pageSize = DATASET_PAGE_SIZES.some(
    (size) => size === view.spec.query.pageSize,
  )
    ? view.spec.query.pageSize
    : DATASET_DEFAULT_PAGE_SIZE

  return {
    ...view,
    spec: {
      query: {
        pageIndex: 0,
        pageSize,
        sorting,
        filters,
      },
      hiddenFields,
      density: view.spec.density,
    },
  }
}

export function createDatasetSavedViewStore({
  workspaceId,
  userId,
  storage,
}: {
  workspaceId: string
  userId: string
  storage?: Storage
}): DatasetSavedViewStore {
  const key = datasetSavedViewStorageKey(workspaceId, userId)
  let resolvedStorage: Storage | null = storage ?? null

  if (!resolvedStorage && typeof window !== 'undefined') {
    try {
      resolvedStorage = window.localStorage
    } catch {
      resolvedStorage = null
    }
  }

  function readAll(): DatasetSavedView[] {
    if (!resolvedStorage) return []

    try {
      const parsed: unknown = JSON.parse(resolvedStorage.getItem(key) ?? '[]')

      return Array.isArray(parsed) ? parsed.filter(isDatasetSavedView) : []
    } catch {
      return []
    }
  }

  function writeAll(views: DatasetSavedView[]) {
    try {
      resolvedStorage?.setItem(key, JSON.stringify(views))
    } catch {
      // Storage can be unavailable in private browsing or under a quota.
      // The current view still works; it simply cannot persist locally.
    }
  }

  return {
    list(datasetId) {
      return readAll().filter((v) => v.datasetId === datasetId)
    },
    save(view) {
      const saved = { ...view, updatedAt: new Date().toISOString() }
      const views = readAll()
      const existing = views.findIndex((candidate) => candidate.id === view.id)

      if (existing >= 0) views[existing] = saved
      else views.push(saved)
      writeAll(views)

      return saved
    },
    remove(datasetId, id) {
      writeAll(
        readAll().filter((v) => !(v.datasetId === datasetId && v.id === id)),
      )
    },
  }
}

// Imported text columns are never marked as categories, so a column such as
// "Condition" only shows itself as a grouping by its values: a few different
// ones, each repeated. Looks at a sample of rows and returns that column.
export function groupingColumnFromRows(
  table: ScientificTableWire,
  rows: readonly ScientificRowWire[],
): ScientificColumnWire | null {
  if (rows.length < 4) return null

  for (const column of table.columns) {
    if (column.logical_type !== 'text' && column.logical_type !== 'category')
      continue

    const values = rows.map(
      (row) => row[column.id] ?? row[column.field_name] ?? null,
    )

    if (values.some((value) => value === null || value === '')) continue
    const distinct = new Set(values).size

    if (distinct >= 2 && distinct <= 12 && distinct * 2 <= rows.length)
      return column
  }

  return null
}

// The text column that names each row, when there are few enough rows to name
// them all along an axis. A linked record is stored as its id, so it can't.
function labelColumnFromRows(
  table: ScientificTableWire,
  rows: readonly ScientificRowWire[],
): ScientificColumnWire | null {
  if (rows.length < 2 || rows.length > 12) return null

  return (
    table.columns.find((column) => {
      if (column.logical_type !== 'text') return false

      const values = rows.map(
        (row) => row[column.id] ?? row[column.field_name] ?? null,
      )

      return !values.includes(null) && new Set(values).size === rows.length
    }) ?? null
  )
}

// Opens a one-number chart as a box per group, once a grouping is known.
export function withGroupingColumn(
  spec: ChartSpec,
  column: ScientificColumnWire,
  table: ScientificTableWire,
): ChartSpec {
  if (spec.type !== 'histogram' || spec.fields.series) return spec

  const yLabel =
    table.columns.find((c) => c.id === spec.fields.y.fieldId)?.label ??
    spec.display.axes.y.label

  return {
    ...spec,
    type: 'box',
    fields: { ...spec.fields, series: { fieldId: column.id } },
    typeParams: { box: { showOutliers: true } },
    display: {
      ...spec.display,
      axes: {
        x: { ...spec.display.axes.x, label: column.label },
        y: { ...spec.display.axes.y, label: yLabel },
      },
    },
  }
}

/**
 * The chart a one-number table opens on once its rows are known: one
 * measurement where the column holds several, split by a grouping if there is
 * one, else a box per group. Null when the rows suggest nothing better.
 */
export function openingChartFromRows(
  spec: ChartSpec,
  table: ScientificTableWire,
  rows: readonly ScientificRowWire[],
): ChartSpec | null {
  const valueId = spec.fields.y.fieldId

  const byId = rows.map((row) =>
    Object.fromEntries(
      table.columns.map((column) => [
        column.id,
        row[column.id] ?? row[column.field_name] ?? null,
      ]),
    ),
  )

  const split = measurementSplit(
    table.columns.map((column) => ({
      id: column.id,
      label: column.label,
      logicalType: column.logical_type,
    })),
    byId,
    valueId,
  )

  if (!split) {
    const column = groupingColumnFromRows(table, rows)

    return column ? withGroupingColumn(spec, column, table) : null
  }

  const shown = openingMeasurement(split)

  const others = {
    ...table,
    columns: table.columns.filter(({ id }) => id !== split.columnId),
  }

  const own = rows.filter((_, index) => byId[index]?.[split.columnId] === shown)
  const grouping = groupingColumnFromRows(others, own)

  const column =
    grouping ??
    labelColumnFromRows(others, own) ??
    table.columns.find(({ id }) => id === split.columnId)!

  const grouped = withGroupingColumn(spec, column, table)

  return showMeasurement(
    // With nothing to compare side by side, draw each value as a point.
    grouping ? grouped : { ...grouped, type: 'strip', typeParams: {} },
    split,
    shown,
    table.columns.find(({ id }) => id === valueId)?.label ?? '',
  )
}

export function buildDefaultChartSpec(
  table: ScientificTableWire,
): ChartSpec | null {
  const numericColumns = table.columns.filter(
    (c) => c.logical_type === 'decimal' || c.logical_type === 'integer',
  )

  if (numericColumns.length === 0) return null

  const y = numericColumns[numericColumns.length >= 2 ? 1 : 0]

  // Two number columns plot one against the other. A single number column has
  // nothing to plot against (X and Y only take numbers), so show how its values
  // are spread, split by a category column when there is one.
  const x = numericColumns.length >= 2 ? numericColumns[0] : null

  // Only a category column groups points. A text column is usually a label
  // that is different on every row, which would draw one series per point.
  const category = table.columns.find((c) => c.logical_type === 'category')

  // One number and a category: compare the groups side by side.
  const grouped = !x && category ? category : null
  const type: ChartType = x ? 'scatter' : grouped ? 'box' : 'histogram'
  const series = category

  return {
    specVersion: CHART_SPEC_VERSION,
    type,
    datasets: [{ datasetId: table.id }],
    fields: {
      x: x ? { fieldId: x.id } : null,
      y: { fieldId: y.id },
      series: series ? { fieldId: series.id } : null,
      color: null,
      size: null,
      facet: null,
      facetRow: null,
      facetCol: null,
      ['shape']: null,
      group: null,
      label: null,
    },
    filters: [],
    transformations: [],
    typeParams: {},
    display: {
      axes: {
        x: { label: x?.label ?? y.label, scale: 'linear' },
        y: { label: x || grouped ? y.label : 'Count', scale: 'linear' },
      },
      series: [
        {
          identifier: 'all',
          label: 'all',
          color: '#006EDC',
        },
      ],
      legend: { visible: true },
    },
    overlays: { errorBars: null, fit: null, references: [] },
  }
}

const transformationParamsSchema = z.object({})

export function validateTransformations(
  transformations: readonly {
    kind: string
    params: unknown
  }[],
): { ok: true } | { ok: false; errors: string[] } {
  const errors: string[] = []

  if (transformations.length > DATASET_MAX_TRANSFORMATIONS) {
    errors.push(
      `At most ${DATASET_MAX_TRANSFORMATIONS} transformations are allowed.`,
    )
  }

  for (const t of transformations) {
    if (t.kind !== 'aggregate' && t.kind !== 'bin' && t.kind !== 'normalise') {
      errors.push(`Unsupported transformation kind: ${String(t.kind)}.`)
    }

    if (!transformationParamsSchema.safeParse(t.params).success) {
      errors.push('Transformation params must be an object.')
    }
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true }
}

export interface DatasetVersionChange {
  added: number
  removed: number
  changed: number

  flags: number
}

export interface DatasetVersionFlagDelta {
  fieldId: string
  kind: string
  source: string
  change: 'added' | 'removed' | 'changed'
  from?: { reason: string; comment: string | null }
  to?: { reason: string; comment: string | null }
}

export interface DatasetVersionRetentionPolicy {
  citedYears: number

  uncitedYears: number
}

export interface DatasetVersionRetention {
  reason: string
  keptUntil: string | null

  policy?: DatasetVersionRetentionPolicy
}

export interface DatasetVersionSource {
  kind: 'pipeline_run' | 'import' | 'manual' | 'api'
  runId: string | null
  definitionName: string | null
  triggerKind: string | null
  status: string | null
  label: string | null
  startedAt: string | null
}

export interface DatasetVersionCitedRevision {
  revisionId: string
  signedAt: string
  signerUserId: string
}

export interface DatasetVersionCitedRun {
  runId: string
  status: string
  triggerKind: string
  startedAt: string
}

export interface DatasetVersionCitedAnalysis {
  blockId: string
  recordId: string
}

export interface DatasetVersionCitations {
  signedRevisions: DatasetVersionCitedRevision[]
  pipelineRuns: DatasetVersionCitedRun[]
  analyses: DatasetVersionCitedAnalysis[]
}

export interface DatasetVersionSummary {
  id: string
  label: string
  createdAt: string
  createdByUserId: string | null
  createdByCredentialId: string | null
  createdByName: string | null
  sourceDatasetRevision: number
  rowCount: number

  contentHash: string

  rowsRemovedAt: string | null
  change: DatasetVersionChange | null
  retention: DatasetVersionRetention
  source: DatasetVersionSource | null
  citedBy: DatasetVersionCitations
}

export async function listDatasetVersionSummaries(
  client: DataClient,
  datasetId: string,
): Promise<DatasetVersionSummary[]> {
  return client.rpc<DatasetVersionSummary[]>('dataset_version_list', {
    p_dataset_id: datasetId,
  })
}

export async function keepDatasetVersion(
  client: DataClient,
  versionId: string,
  reason: string,
): Promise<void> {
  await client.rpc('keep_dataset_version', {
    p_version_id: versionId,
    p_reason: reason.trim(),
  })
}

export async function compareDatasetVersions(
  client: DataClient,
  versionA: string,
  versionB: string,
  limit = 100,
  offset = 0,
): Promise<{
  counts: DatasetVersionChange
  columns: Array<{ fieldId: string; kind: string }>
  rows: Array<{
    rowId: string
    kind: string
    fields: Array<{ fieldId: string; from: unknown; to: unknown }>
    flagFields: DatasetVersionFlagDelta[]
  }>
}> {
  return client.rpc('compare_dataset_versions', {
    p_version_a: versionA,
    p_version_b: versionB,
    p_limit: limit,
    p_offset: offset,
  })
}
