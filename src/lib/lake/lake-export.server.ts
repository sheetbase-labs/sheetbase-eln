import { createHash, randomUUID } from 'node:crypto'
import type { QueryResultRow } from 'pg'
import { z } from 'zod'

import { describeFieldMeaning, readFieldMeanings } from '../field-meaning'
import type { FieldMeaning } from '../field-meaning'
import { env } from '../../env.server'
import { recordAddress } from '../record-address'
import { logger } from '../logger'
import type { ObjectStorage } from '../file-storage/types'
import {
  commitLakeTable,
  createAliasViews,
  dropLakeTable,
  lakeFileKey,
  renameLakeTable,
} from './ducklake'
import type { LakeFileEntry } from './ducklake'
import { writeIcebergMetadata } from './lake-iceberg.server'
import { LAKE_FILE_ROWS, writeLakeParquet } from './lake-parquet'
import type { LakeColumn, LakeType } from './lake-parquet'

export interface LakeConnection {
  query: <T extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[],
  ) => Promise<{ rows: T[] }>
}

export interface LakeRefreshDeps {
  connect: () => Promise<LakeConnection & { end: () => Promise<void> }>
  storage: ObjectStorage

  baseUrl: string
}

export interface LakeRefreshResult {
  tables: number
  written: number
  retired: number
  failed: number
}

export const LAKE_MAX_ROWS = 2_000_000

const VERSIONS_PER_PASS = 25
const MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024

// Bump when what a table holds changes shape (new columns, new comments), so
// tables written the old way are written again.
export const LAKE_FORMAT = 3

interface LakeLabel {
  key: string
  label: string
  unit: string | null
  description?: string | null
}

interface LakeVersion {
  id: string
  label: string
  columns: LakeColumn[]
  labels: LakeLabel[]
  rows: () => Promise<unknown[][]>
  createdAt: string

  // Who saved it. Names are looked up once the rows are read.
  userId: string | null
  credentialId: string | null
  author: string
}

interface LakeSource {
  kind: 'model_view' | 'dataset' | 'dataset_live'

  key: string
  label: string

  // The readable name, and what is added to it for a second kind of table of
  // the same thing (`_live`). `code` tells two same-named things apart.
  baseName: string
  suffix: string
  code: string

  fingerprint: string
  columns: LakeColumn[]
  labels: LakeLabel[]
  comment: string

  // The commit message of a plain refresh.
  message: string

  rows: () => Promise<unknown[][]>

  versions?: LakeVersion[]
}

interface LakeTableRow extends QueryResultRow {
  id: string
  table_name: string
  source_kind: string
  source_key: string
  status: string
  source_fingerprint: string | null
  snapshots: Array<{ versionId: string; label: string; snapshotId: number }>
  columns: unknown
  format: number
  storage_dir: string | null
  aliases: string[]
  iceberg_metadata: string | null
  ducklake_table_id: string | null
}

const sha = (text: string) => createHash('sha256').update(text).digest('hex')

export function lakeName(raw: string, fallback: string, max = 60): string {
  const cleaned = raw
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '_')
    .replaceAll(/^_+|_+$/g, '')

  const named = /^[a-z]/.test(cleaned) ? cleaned : `${fallback}_${cleaned}`

  // A long name is cut between words, not through one.
  const cut =
    named.length <= max
      ? named
      : named.slice(0, max).replace(/_[^_]*$/, '') || named.slice(0, max)

  return cut.replace(/_+$/, '') || fallback
}

function postgresType(typeName: string): LakeType {
  switch (typeName) {
    case 'bigint':
    case 'integer':
    case 'smallint':
      return 'int64'
    case 'numeric':
    case 'double precision':
    case 'real':
      return 'float64'
    case 'boolean':
      return 'boolean'
    case 'date':
      return 'date'
    case 'timestamp with time zone':
    case 'timestamp without time zone':
      return 'timestamptz'
    default:
      return 'varchar'
  }
}

function datasetType(logicalType: string): LakeType {
  switch (logicalType) {
    case 'integer':
      return 'int64'
    case 'decimal':
    case 'duration':
      return 'float64'
    case 'boolean':
      return 'boolean'
    case 'date':
      return 'date'
    case 'timestamp':
      return 'timestamptz'
    default:
      return 'varchar'
  }
}

type LakeCellValue =
  | string
  | number
  | boolean
  | Date
  | null
  | LakeCellValue[]
  | { [key: string]: LakeCellValue }

const jsonObject = z.record(z.string(), z.json())

function cell(value: LakeCellValue): string | LakeCellValue {
  if (value === null) return value

  if (Array.isArray(value) || jsonObject.safeParse(value).success)
    return JSON.stringify(value)

  return value
}

async function asExporter<T>(
  conn: LakeConnection,
  workspaceId: string,
  userId: string,
  work: () => Promise<T>,
): Promise<T> {
  await conn.query('BEGIN READ ONLY')

  try {
    const ready = (
      await conn.query<{ ready: boolean }>(
        `SELECT internal.reporting_ready() AS ready`,
      )
    ).rows[0]?.ready

    await conn.query(
      `SET LOCAL ROLE ${ready ? 'reporting_owner' : 'authenticated'}`,
    )
    await conn.query(`SELECT set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({
        role: 'authenticated',
        sub: userId,
        workspace_id: workspaceId,
      }),
    ])
    const result = await work()
    await conn.query('COMMIT')

    return result
  } catch (error) {
    await conn.query('ROLLBACK').catch(() => undefined)
    throw error
  }
}

interface ViewInfo {
  view_name: string
  model_key: string
  model_name: string
  columns: Array<{
    name: string
    type: string
    label: string | null
    unit: string | null
  }>
}

async function discoverViews(
  conn: LakeConnection,
  workspaceId: string,
): Promise<ViewInfo[]> {
  const views = (
    await conn.query<{
      view_name: string
      model_key: string
      model_name: string
    }>(
      `SELECT view_name, model_key, model_name FROM internal.reporting_views
        WHERE workspace_id = $1 ORDER BY view_name`,
      [workspaceId],
    )
  ).rows

  const out: ViewInfo[] = []

  // The labels and units the lab gave each field travel with the column.
  const meaning = new Map(
    (
      await conn.query<{
        view_name: string
        column_name: string
        label: string | null
        unit: string | null
      }>(
        `SELECT v.view_name, c.column_name, c.label, c.unit
           FROM internal.reporting_columns c
           JOIN internal.reporting_views v
             ON v.workspace_id = c.workspace_id AND v.model_key = c.model_key
          WHERE c.workspace_id = $1`,
        [workspaceId],
      )
    ).rows.map((r) => [`${r.view_name}.${r.column_name}`, r]),
  )

  for (const view of views) {
    const found = (
      await conn.query<{ name: string; type: string }>(
        `SELECT a.attname AS name, format_type(a.atttypid, NULL) AS type
           FROM pg_catalog.pg_attribute a
          WHERE a.attrelid = to_regclass(format('data.%I', $1::text))
            AND a.attnum > 0 AND NOT a.attisdropped
          ORDER BY a.attnum`,
        [view.view_name],
      )
    ).rows

    const columns = found.map((c) => ({
      ...c,
      label: meaning.get(`${view.view_name}.${c.name}`)?.label ?? null,
      unit: meaning.get(`${view.view_name}.${c.name}`)?.unit ?? null,
    }))

    if (columns.length > 0) out.push({ ...view, columns })
  }

  return out
}

// What each field means, found by model field or by dataset field id.
interface MeaningIndex {
  model: Map<string, FieldMeaning>
  schema: Map<string, FieldMeaning>
}

const NO_MEANING: MeaningIndex = { model: new Map(), schema: new Map() }

async function loadMeanings(
  conn: LakeConnection,
  workspaceId: string,
): Promise<MeaningIndex> {
  const found = await readFieldMeanings(
    {
      rpc: async <T>() =>
        (
          await conn.query<{ m: T }>(
            `SELECT api.list_field_meanings($1) AS m`,
            [workspaceId],
          )
        ).rows[0].m,
    },
    workspaceId,
  )

  const index: MeaningIndex = { model: new Map(), schema: new Map() }

  for (const m of found) {
    if (m.source === 'model') index.model.set(`${m.sourceId}|${m.fieldKey}`, m)

    if (m.source === 'schema' && m.fieldId) index.schema.set(m.fieldId, m)
  }

  return index
}

// The unit (with its UCUM code), shared list and public terms of a field join
// the column's own label and note, so every reader of the lake sees them.
function withMeaning(label: LakeLabel, meaning: FieldMeaning | undefined) {
  if (!meaning) return label

  const extra = describeFieldMeaning({
    ...meaning,
    description: null,
    unit: null,
  })

  const unit = meaning.unit
    ? meaning.unit.ucum
      ? `${meaning.unit.text} (UCUM ${meaning.unit.ucum})`
      : meaning.unit.text
    : label.unit

  return {
    ...label,
    unit,
    description:
      [label.description ?? meaning.description, extra]
        .filter(Boolean)
        .join(' ') || null,
  }
}

const BUILT_IN_LABELS = new Map([
  ['id', 'Record id'],
  ['display_id', 'Record number'],
  ['title', 'Title'],
  ['project_key', 'Project'],
  ['status', 'Status'],
  ['created_at', 'Created'],
  ['updated_at', 'Last changed'],
  ['archived_at', 'Archived'],
  ['address', 'Web address'],
])

const BUILT_IN_NOTES = new Map([
  ['id', 'Stable internal id (uuid); use display_id to read it.'],
  ['display_id', 'The number people use for the record, such as SAM-0007.'],
  ['project_key', 'The project the record belongs to.'],
  ['status', 'Where the record is in its workflow.'],
  [
    'address',
    "The record's lasting web address. It never changes when the record is renamed or moved; a tool that asks it for JSON-LD gets the record as data.",
  ],
  [
    'archived_at',
    'When the record was archived; empty while it is current. Archived records stay in the table so older analyses can still refer to them. Filter archived_at IS NULL for current records only.',
  ],
])

// When each archived record or project was archived. Instruments cannot be
// archived. The stamp goes into the fingerprint so archiving or restoring a
// record refreshes the table.
async function archivedStamps(conn: LakeConnection, workspaceId: string) {
  const result = await conn.query<{ id: string; archived_at: string }>(
    `SELECT id::text AS id,
       to_char(archived_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS archived_at FROM (
       SELECT id, archived_at FROM api.records
        WHERE workspace_id = $1 AND archived_at IS NOT NULL AND deleted_at IS NULL
       UNION ALL
       SELECT id, archived_at FROM api.projects
        WHERE workspace_id = $1 AND archived_at IS NOT NULL
     ) a ORDER BY id`,
    [workspaceId],
  )

  const when = new Map(result.rows.map((row) => [row.id, row.archived_at]))

  return {
    when,
    stamp: sha(
      result.rows.map((row) => `${row.id}@${row.archived_at}`).join(','),
    ),
  }
}

async function modelViewSources(
  conn: LakeConnection,
  workspaceId: string,
  views: ViewInfo[],
  meanings: MeaningIndex,
): Promise<LakeSource[]> {
  const suffix = `_${workspaceId.replaceAll('-', '').slice(-6)}`
  const sources: LakeSource[] = []
  const archived = await archivedStamps(conn, workspaceId)

  const recordBacked = new Set(
    (
      await conn.query<{ key: string }>(
        `SELECT key FROM api.model_kinds WHERE identity_table = 'api.records'`,
      )
    ).rows.map((row) => row.key),
  )

  for (const view of views) {
    const columns = view.columns
    const hasArchived = columns.some((c) => c.name === 'archived_at')

    const lakeColumns: LakeColumn[] = columns.map((c) => ({
      name: c.name,
      type: postgresType(c.type),
    }))

    if (!hasArchived) {
      lakeColumns.push({ name: 'archived_at', type: 'timestamptz' })
    }

    // Every record-backed table says where its rows live on the web.
    const hasAddress =
      recordBacked.has(view.model_key) &&
      !columns.some((c) => c.name === 'address') &&
      columns.some((c) => c.name === 'id')

    if (hasAddress) lakeColumns.push({ name: 'address', type: 'varchar' })

    const base = view.view_name.endsWith(suffix)
      ? view.view_name.slice(0, -suffix.length)
      : view.view_name

    const select = columns
      .map((c) => `"${c.name.replaceAll('"', '""')}"`)
      .join(', ')

    const labels = columns.map((c) =>
      withMeaning(
        {
          key: c.name,
          label: c.label ?? BUILT_IN_LABELS.get(c.name) ?? c.name,
          unit: c.unit,
          description: BUILT_IN_NOTES.get(c.name) ?? null,
        },
        meanings.model.get(`${view.model_key}|${c.name}`),
      ),
    )

    if (!hasArchived) {
      labels.push(
        withMeaning(
          {
            key: 'archived_at',
            label: 'Archived',
            unit: null,
            description: BUILT_IN_NOTES.get('archived_at') ?? null,
          },
          undefined,
        ),
      )
    }

    if (hasAddress) {
      labels.push(
        withMeaning(
          {
            key: 'address',
            label: BUILT_IN_LABELS.get('address') ?? 'address',
            unit: null,
            description: BUILT_IN_NOTES.get('address') ?? null,
          },
          undefined,
        ),
      )
    }

    const hasUpdated = columns.some((c) => c.name === 'updated_at')

    const fingerprintSql = hasUpdated
      ? `SELECT count(*)::text AS n, coalesce(max(updated_at)::text, '') AS m FROM data."${view.view_name}"`
      : `SELECT count(*)::text AS n, '' AS m FROM data."${view.view_name}"`

    const stamp = (await conn.query<{ n: string; m: string }>(fingerprintSql))
      .rows[0]

    // Only this table's archived records count, so archiving one record
    // rewrites one table.
    const archivedHere = hasArchived
      ? []
      : (
          await conn.query<{ id: string }>(
            `SELECT id::text AS id FROM data."${view.view_name}" WHERE id = ANY($1::uuid[]) ORDER BY id`,
            [[...archived.when.keys()]],
          )
        ).rows.map((row) => `${row.id}@${archived.when.get(row.id)}`)

    sources.push({
      kind: 'model_view',
      key: base,
      label: view.model_name,
      baseName: lakeName(base, 'model'),
      suffix: '',
      code: lakeName(base, 'model'),
      message: `Refresh ${view.model_name}`,
      comment: `Current ${view.model_name} records, as the app shows them to the person who switched open tables on. Archived records stay in it; archived_at says which. Rewritten when the records change; it keeps no history.`,
      fingerprint: sha(
        `${LAKE_FORMAT}|${hasAddress ? env.BETTER_AUTH_URL : ''}|${stamp.n}|${stamp.m}|${columns.map((c) => `${c.name}:${c.type}`).join(',')}|${sha(JSON.stringify(labels))}|${sha(archivedHere.join(','))}`,
      ),
      columns: lakeColumns,
      labels,
      rows: async () => {
        const result = await conn.query<QueryResultRow>(
          `SELECT ${select} FROM data."${view.view_name}" LIMIT ${LAKE_MAX_ROWS + 1}`,
        )

        if (result.rows.length > LAKE_MAX_ROWS) {
          throw new Error(
            `${view.model_name} has more than ${LAKE_MAX_ROWS} rows, which is more than one pass writes`,
          )
        }

        return result.rows.map((row) => {
          const cells = columns.map((c) => cell(row[c.name]))

          if (!hasArchived) {
            const at = archived.when.get(String(row.id))
            cells.push(at ? cell(new Date(at)) : null)
          }

          if (hasAddress) {
            cells.push(recordAddress(env.BETTER_AUTH_URL, String(row.id)))
          }

          return cells
        })
      },
    })
  }

  return sources
}

interface DatasetWire {
  id: string
  name: string
  display_id: string | null
  revision: string
  schema_version_id: string
  lifecycle: string
}

interface DatasetVersionWire {
  id: string
  dataset_id: string
  label: string
  schema_version_id: string
  created_at: string
  created_by_user_id: string | null
  created_by_credential_id: string | null
}

interface DatasetField {
  field_id: string
  key: string
  label: string
  description: string | null
  logical_type: string
  quantity: { storageUnit?: string } | null
  name: string
}

interface ApiRow {
  rowId: string
  revision: number | string
  values: Record<string, LakeCellValue>
}

interface ApiPage {
  rows: ApiRow[]
  totalCount: number
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// One line a reader sees beside a column: the lab's own words for it, its unit
// and its description.
export function columnComment(label: LakeLabel): string {
  return [
    label.label,
    label.unit ? `unit: ${label.unit}` : null,
    label.description,
  ]
    .filter((part): part is string => Boolean(part))
    .join(' | ')
}

function columnComments(labels: LakeLabel[], columns: LakeColumn[]) {
  return columns.map((c) => {
    const found = labels.find((l) => l.key === c.name)

    return found ? columnComment(found) : null
  })
}

async function datasetFields(
  conn: LakeConnection,
  schemaVersionId: string,
): Promise<DatasetField[]> {
  const fields = (
    await conn.query<Omit<DatasetField, 'name'>>(
      `SELECT field_id, key, label, description, logical_type, quantity
         FROM api.dataset_schema_version_fields
        WHERE schema_version_id = $1 AND lifecycle = 'active'
        ORDER BY display_order`,
      [schemaVersionId],
    )
  ).rows

  const used = new Set(['row_id', 'row_revision'])

  return fields.map((f) => {
    let name = lakeName(f.key, 'field')

    while (used.has(name)) name = `${name}_`
    used.add(name)

    if (f.logical_type === 'reference') {
      used.add(`${name}_display_id`)
      used.add(`${name}_title`)
    }

    return { ...f, name }
  })
}

// A link to a record keeps its id and gets two readable columns beside it: the
// number people use for the record, and its title.
function datasetColumns(fields: DatasetField[], meanings: MeaningIndex) {
  const columns: LakeColumn[] = [
    { name: 'row_id', type: 'varchar' },
    { name: 'row_revision', type: 'int64' },
  ]

  const labels: LakeLabel[] = [
    {
      key: 'row_id',
      label: 'Row',
      unit: null,
      description: 'Stable id of the row; it stays the same across versions.',
    },
    {
      key: 'row_revision',
      label: 'Row revision',
      unit: null,
      description: 'Counts the changes made to this row.',
    },
  ]

  for (const f of fields) {
    columns.push({ name: f.name, type: datasetType(f.logical_type) })
    labels.push(
      withMeaning(
        {
          key: f.name,
          label: f.label,
          unit: f.quantity?.storageUnit ?? null,
          description:
            f.logical_type === 'reference'
              ? [f.description, 'Id of the linked record.']
                  .filter(Boolean)
                  .join(' ')
              : f.description,
        },
        meanings.schema.get(f.field_id),
      ),
    )

    if (f.logical_type === 'reference') {
      columns.push(
        { name: `${f.name}_display_id`, type: 'varchar' },
        { name: `${f.name}_title`, type: 'varchar' },
      )
      labels.push(
        {
          key: `${f.name}_display_id`,
          label: `${f.label} (number)`,
          unit: null,
          description: 'The number people use for the linked record.',
        },
        {
          key: `${f.name}_title`,
          label: `${f.label} (title)`,
          unit: null,
          description: 'Title of the linked record.',
        },
      )
    }
  }

  return { columns, labels }
}

async function linkedRecords(
  conn: LakeConnection,
  ids: string[],
): Promise<Map<string, { identifier: string; title: string }>> {
  const wanted = ids.filter((id) => UUID.test(id))

  if (wanted.length === 0) return new Map()

  const found = (
    await conn.query<{ id: string; identifier: string; title: string }>(
      `SELECT id, identifier, title FROM api.records WHERE id = ANY($1::uuid[])`,
      [wanted],
    )
  ).rows

  return new Map(found.map((r) => [r.id, r]))
}

const linkValue = z.union([z.string(), z.array(z.unknown())])

function linkIds(value: LakeCellValue | undefined): string[] {
  const parsed = linkValue.safeParse(value)

  if (!parsed.success) return []

  const single = z.string().safeParse(parsed.data)

  if (single.success) return [single.data]

  return z
    .array(z.unknown())
    .parse(parsed.data)
    .flatMap((v) => {
      const id = z.string().safeParse(v)

      return id.success ? [id.data] : []
    })
}

async function datasetRows(
  conn: LakeConnection,
  fields: DatasetField[],
  fetchPage: (offset: number) => Promise<ApiPage>,
  limitLabel: string,
): Promise<unknown[][]> {
  const out: unknown[][] = []
  let offset = 0

  for (;;) {
    const page = await fetchPage(offset)

    const links = await linkedRecords(
      conn,
      page.rows.flatMap((row) =>
        fields
          .filter((f) => f.logical_type === 'reference')
          .flatMap((f) => linkIds(row.values[f.field_id])),
      ),
    )

    for (const row of page.rows) {
      out.push([
        row.rowId,
        row.revision,
        ...fields.flatMap((f) => {
          const value = row.values[f.field_id] ?? null
          const base = cell(value)

          if (f.logical_type !== 'reference') return [base]

          const linked = linkIds(value).map((id) => links.get(id))

          return [
            base,
            linked.length > 0
              ? linked.map((r) => r?.identifier ?? '').join(', ')
              : null,
            linked.length > 0
              ? linked.map((r) => r?.title ?? '').join(', ')
              : null,
          ]
        }),
      ])
    }

    offset += page.rows.length

    if (offset >= page.totalCount || page.rows.length === 0) break

    if (out.length > LAKE_MAX_ROWS) {
      throw new Error(`${limitLabel} has more rows than one pass writes`)
    }
  }

  return out
}

async function datasetSources(
  conn: LakeConnection,
  meanings: MeaningIndex,
): Promise<LakeSource[]> {
  const datasets = (
    await conn.query<DatasetWire>(
      `SELECT id, name, display_id, revision::text AS revision, schema_version_id, lifecycle
         FROM api.datasets ORDER BY created_at, id`,
    )
  ).rows

  const versions = (
    await conn.query<DatasetVersionWire>(
      `SELECT id, dataset_id, label, schema_version_id, created_at::text AS created_at,
              created_by_user_id, created_by_credential_id
         FROM api.dataset_versions ORDER BY created_at, id`,
    )
  ).rows

  const byDataset = new Map<string, DatasetVersionWire[]>()

  for (const v of versions) {
    const list = byDataset.get(v.dataset_id) ?? []
    list.push(v)
    byDataset.set(v.dataset_id, list)
  }

  const sources: LakeSource[] = []

  for (const dataset of datasets) {
    const list = byDataset.get(dataset.id) ?? []

    if (dataset.lifecycle !== 'active' && list.length === 0) continue

    const code = (dataset.display_id ?? dataset.id.slice(0, 8)).toLowerCase()
    const baseName = lakeName(dataset.name, 'ds', 40)
    const shown = dataset.display_id ?? 'dataset'
    const fields = await datasetFields(conn, dataset.schema_version_id)
    const head = datasetColumns(fields, meanings)

    const common = {
      key: dataset.id,
      label: dataset.name,
      baseName,
      code: lakeName(code, 'ds'),
    }

    if (list.length > 0) {
      const latest = list[list.length - 1]
      const latestFields = await datasetFields(conn, latest.schema_version_id)
      const latestHead = datasetColumns(latestFields, meanings)

      const versionList: LakeVersion[] = []

      for (const v of list) {
        const vFields = await datasetFields(conn, v.schema_version_id)
        const vHead = datasetColumns(vFields, meanings)

        versionList.push({
          id: v.id,
          label: v.label,
          columns: vHead.columns,
          labels: vHead.labels,
          createdAt: v.created_at,
          userId: v.created_by_user_id,
          credentialId: v.created_by_credential_id,
          author: 'Sheetbase',
          rows: () =>
            datasetRows(
              conn,
              vFields,
              async (offset) =>
                (
                  await conn.query<{ page: ApiPage }>(
                    `SELECT api.query_dataset_version_rows($1, 1000, $2) AS page`,
                    [v.id, offset],
                  )
                ).rows[0].page,
              dataset.name,
            ),
        })
      }

      sources.push({
        ...common,
        kind: 'dataset',
        suffix: '',
        fingerprint: sha(`${LAKE_FORMAT}|${list.map((v) => v.id).join(',')}`),
        columns: latestHead.columns,
        labels: latestHead.labels,
        message: `Dataset ${shown}`,
        comment: `Saved versions of the dataset "${dataset.name}" (${shown}). Each snapshot is one version a person saved, with its name, who saved it and when in the commit information; read an earlier one with AT (VERSION => n). Changes nobody has saved yet are not here: they are in the table of the same name ending _live.`,
        rows: versionList[versionList.length - 1].rows,
        versions: versionList,
      })
    }

    // A renamed or retitled linked record changes what the live copy shows,
    // even though nobody touched the dataset.
    const linkStamp = fields.some((f) => f.logical_type === 'reference')
      ? (
          await conn.query<{ stamp: string }>(
            `SELECT count(*)::text || ':' || coalesce(max(r.updated_at)::text, '') AS stamp
               FROM api.dataset_rows dr
               JOIN api.dataset_row_values v ON v.row_id = dr.id AND v.reference_id IS NOT NULL
               JOIN api.records r ON r.id = v.reference_id
              WHERE dr.dataset_id = $1`,
            [dataset.id],
          )
        ).rows[0].stamp
      : ''

    sources.push({
      ...common,
      kind: 'dataset_live',
      suffix: '_live',
      fingerprint: sha(
        `${LAKE_FORMAT}|${dataset.revision}|${dataset.schema_version_id}|${linkStamp}|${sha(JSON.stringify(head.labels))}`,
      ),
      columns: head.columns,
      labels: head.labels,
      message: `Live copy of ${shown} at change ${dataset.revision}`,
      comment: `LIVE working copy of the dataset "${dataset.name}" (${shown}) as of change ${dataset.revision}. It includes changes nobody has saved as a version yet, so it can differ from every saved version. The saved versions are in the table of the same name without _live.`,
      rows: () =>
        datasetRows(
          conn,
          fields,
          async (offset) =>
            (
              await conn.query<{ page: ApiPage }>(
                `SELECT api.query_dataset_rows($1, '{}'::jsonb, 1000, $2) AS page`,
                [dataset.id, offset],
              )
            ).rows[0].page,
          dataset.name,
        ),
    })
  }

  return sources
}

// The person or key that saved each version, by name. Looked up outside the
// exporter's role, because the user table is not theirs to read.
async function nameAuthors(
  conn: LakeConnection,
  sources: LakeSource[],
): Promise<void> {
  const versions = sources.flatMap((s) => s.versions ?? [])

  const userIds = [
    ...new Set(versions.flatMap((v) => (v.userId ? [v.userId] : []))),
  ]

  const credentialIds = [
    ...new Set(
      versions.flatMap((v) => (v.credentialId ? [v.credentialId] : [])),
    ),
  ]

  const users = new Map(
    userIds.length === 0
      ? []
      : (
          await conn.query<{ id: string; name: string }>(
            `SELECT id, name FROM internal."user" WHERE id = ANY($1)`,
            [userIds],
          )
        ).rows.map((r) => [r.id, r.name]),
  )

  const credentials = new Map(
    credentialIds.length === 0
      ? []
      : (
          await conn.query<{ id: string; name: string }>(
            `SELECT id::text AS id, name FROM internal.api_credentials WHERE id = ANY($1::uuid[])`,
            [credentialIds],
          )
        ).rows.map((r) => [r.id, r.name]),
  )

  for (const v of versions) {
    if (v.userId) v.author = users.get(v.userId) ?? 'A former member'
    else if (v.credentialId)
      v.author = `${credentials.get(v.credentialId) ?? 'An API key'} (API key)`
  }
}

async function writeFiles(
  deps: LakeRefreshDeps,
  workspaceId: string,
  dir: string,
  columns: LakeColumn[],
  rows: unknown[][],
): Promise<LakeFileEntry[]> {
  const chunks: unknown[][][] = rows.length === 0 ? [[]] : []

  for (let i = 0; i < rows.length; i += LAKE_FILE_ROWS) {
    chunks.push(rows.slice(i, i + LAKE_FILE_ROWS))
  }

  const files = await Promise.all(
    chunks.map(async (chunk) => {
      const parquet = await writeLakeParquet(columns, chunk)
      const name = `ducklake-${randomUUID()}.parquet`

      await deps.storage.putStream(
        lakeFileKey(workspaceId, dir, name),
        // SAFETY: `parquet.bytes` is a plain `Uint8Array` view of a Node buffer; a
        new Blob([parquet.bytes as BlobPart]).stream(),
        MAX_FILE_BYTES,
      )

      return {
        path: name,
        recordCount: parquet.recordCount,
        fileSizeBytes: parquet.bytes.byteLength,
        footerSize: parquet.footerSize,
        stats: parquet.stats,
      }
    }),
  )

  return files
}

// Each table gets its readable name from what it holds. Two tables that would
// share a name, or a name another table has used, take the dataset's number.
function assignNames(
  sources: LakeSource[],
  known: LakeTableRow[],
): Map<LakeSource, string> {
  const wanted = new Map<string, number>()

  for (const s of sources) {
    const name = `${s.baseName}${s.suffix}`
    wanted.set(name, (wanted.get(name) ?? 0) + 1)
  }

  const owner = new Map<string, string>()

  for (const k of known) {
    owner.set(k.table_name, `${k.source_kind}:${k.source_key}`)

    for (const a of k.aliases) owner.set(a, `${k.source_kind}:${k.source_key}`)
  }

  const names = new Map<LakeSource, string>()
  const taken = new Set<string>()

  for (const s of sources) {
    const plain = `${s.baseName}${s.suffix}`
    const withCode = `${s.baseName}_${s.code}${s.suffix}`.slice(0, 63)
    const mine = `${s.kind}:${s.key}`
    const other = owner.get(plain)

    let name =
      (wanted.get(plain) ?? 0) > 1 || (other && other !== mine)
        ? withCode
        : plain

    let n = 2

    while (taken.has(name)) name = `${withCode}_${n++}`

    taken.add(name)
    names.set(s, name)
  }

  return names
}

export async function refreshWorkspaceLake(
  deps: LakeRefreshDeps,
  input: {
    workspaceId: string
    exporterUserId: string
    // Stops between tables, so a worker that is shutting down lets go soon.
    signal?: AbortSignal
  },
): Promise<LakeRefreshResult> {
  const { workspaceId, exporterUserId } = input
  const conn = await deps.connect()

  const result: LakeRefreshResult = {
    tables: 0,
    written: 0,
    retired: 0,
    failed: 0,
  }

  try {
    const dataPath = `${deps.baseUrl.replace(/\/$/, '')}/api/lake/files/${workspaceId}/`

    const schema = (
      await conn.query<{ s: string }>(
        `SELECT internal.ensure_lake_catalogue($1, $2) AS s`,
        [workspaceId, dataPath],
      )
    ).rows[0].s

    const views = await discoverViews(conn, workspaceId)

    const sources = await asExporter(
      conn,
      workspaceId,
      exporterUserId,
      async () => {
        const allowed = (
          await conn.query<{ ok: boolean }>(
            `SELECT api.has_data_access($1) AS ok`,
            [workspaceId],
          )
        ).rows[0]?.ok

        if (!allowed) {
          throw new Error(
            'The person who turned on open tables no longer has data access. Turn them on again as someone who does.',
          )
        }

        // A lake without the shared meaning is still a lake: say so and go on.
        let meanings = NO_MEANING

        try {
          meanings = await loadMeanings(conn, workspaceId)
        } catch (error) {
          logger.warn('lake field meanings unavailable', {
            workspaceId,
            error: error instanceof Error ? error.message : String(error),
          })
        }

        return [
          ...(await modelViewSources(conn, workspaceId, views, meanings)),
          ...(await datasetSources(conn, meanings)),
        ]
      },
    )

    await nameAuthors(conn, sources)

    const known = (
      await conn.query<LakeTableRow>(
        `SELECT id, table_name, source_kind, source_key, status, source_fingerprint, snapshots, columns,
                format, storage_dir, aliases, iceberg_metadata, ducklake_table_id
           FROM api.lake_tables WHERE workspace_id = $1`,
        [workspaceId],
      )
    ).rows

    const bySource = new Map(
      known.map((k) => [`${k.source_kind}:${k.source_key}`, k]),
    )

    const names = assignNames(sources, known)

    for (const source of sources) {
      if (input.signal?.aborted) break

      const tableName = names.get(source) ?? source.baseName
      let knownRow = bySource.get(`${source.kind}:${source.key}`)
      result.tables++

      try {
        if (knownRow)
          knownRow = await moveToName(conn, schema, knownRow, tableName)

        if (
          knownRow &&
          knownRow.status === 'ready' &&
          knownRow.source_fingerprint === source.fingerprint &&
          knownRow.format >= LAKE_FORMAT
        ) {
          if (!knownRow.iceberg_metadata) {
            await publishIceberg(deps, conn, {
              workspaceId,
              schema,
              source,
              tableName,
              dir: knownRow.storage_dir ?? knownRow.table_name,
              tableId: Number(knownRow.ducklake_table_id),
            })
          }

          continue
        }

        const written = await writeSource(deps, conn, {
          workspaceId,
          exporterUserId,
          schema,
          tableName,
          source,
          knownRow,
        })

        if (written) result.written++
      } catch (error) {
        result.failed++
        const message = error instanceof Error ? error.message : String(error)
        logger.warn('open table failed', {
          workspaceId,
          tableName,
          error: message,
        })
        await conn.query(
          `INSERT INTO api.lake_tables (workspace_id, source_kind, source_key, source_label, table_name, status, last_error)
           VALUES ($1, $2, $3, $4, $5, 'failed', $6)
           ON CONFLICT (workspace_id, table_name)
           DO UPDATE SET status = 'failed', last_error = $6, updated_at = now()`,
          [
            workspaceId,
            source.kind,
            source.key,
            source.label,
            tableName,
            message.slice(0, 500),
          ],
        )
      }
    }

    const live = new Set(sources.map((s) => `${s.kind}:${s.key}`))

    for (const row of known) {
      if (row.status === 'retired') continue

      if (live.has(`${row.source_kind}:${row.source_key}`)) continue
      await dropLakeTable(conn, schema, row.table_name)
      await conn.query(
        `UPDATE api.lake_tables SET status = 'retired', updated_at = now() WHERE id = $1`,
        [row.id],
      )
      result.retired++
    }

    await conn.query(`SELECT internal.record_lake_run($1, $2, $3)`, [
      workspaceId,
      result.failed > 0 ? 'partial' : 'ok',
      result.failed > 0
        ? `${result.failed} table(s) could not be written`
        : null,
    ])

    return result
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    await conn
      .query(`SELECT internal.record_lake_run($1, 'failed', $2)`, [
        workspaceId,
        message,
      ])
      .catch(() => undefined)
    throw error
  } finally {
    await conn.end()
  }
}

// A table written under another name is renamed in place. Its files stay in
// the folder they were made in, the old name stays readable as a view, and the
// old name still finds it for pipeline steps. A retired table that still holds
// the wanted name gives it up first.
async function moveToName(
  conn: LakeConnection,
  schema: string,
  row: LakeTableRow,
  tableName: string,
): Promise<LakeTableRow> {
  if (row.table_name === tableName) return row

  await conn.query(
    `UPDATE api.lake_tables
        SET table_name = left(table_name, 40) || '_retired_' || left(id::text, 8)
      WHERE workspace_id = (SELECT workspace_id FROM api.lake_tables WHERE id = $1)
        AND table_name = $2 AND status = 'retired'`,
    [row.id, tableName],
  )

  const dir = row.storage_dir ?? row.table_name

  const aliases = [...new Set([...row.aliases, row.table_name])].filter(
    (a) => a !== tableName,
  )

  if (row.status === 'ready' && row.format >= LAKE_FORMAT) {
    await renameLakeTable(conn, schema, {
      from: row.table_name,
      to: tableName,
      aliases: row.aliases.filter((a) => a !== tableName),
    })
    await createAliasViews(conn, schema, tableName, [row.table_name])
  }

  await conn.query(
    `UPDATE api.lake_tables
        SET table_name = $2, aliases = $3, storage_dir = $4, updated_at = now()
      WHERE id = $1`,
    [row.id, tableName, aliases, dir],
  )

  return { ...row, table_name: tableName, aliases, storage_dir: dir }
}

async function writeSource(
  deps: LakeRefreshDeps,
  conn: LakeConnection,
  input: {
    workspaceId: string
    exporterUserId: string
    schema: string
    tableName: string
    source: LakeSource
    knownRow: LakeTableRow | undefined
  },
): Promise<boolean> {
  const { workspaceId, exporterUserId, schema, tableName, source } = input
  let { knownRow } = input

  const dir = knownRow?.storage_dir ?? knownRow?.table_name ?? tableName
  let aliases = knownRow?.aliases ?? []

  // Tables written before this shape are written again, under the new name.
  const rebuild = Boolean(knownRow && knownRow.format < LAKE_FORMAT)

  if (knownRow && rebuild && knownRow.status === 'ready') {
    await dropLakeTable(conn, schema, knownRow.table_name)
  }

  if (rebuild) {
    knownRow = knownRow && { ...knownRow, snapshots: [] }
  }

  let snapshotId = 0
  let tableId = 0
  let rowCount = 0
  let byteSize = 0
  let fileCount = 0
  let columns = source.columns
  const snapshots = [...(knownRow?.snapshots ?? [])]

  if (source.kind === 'dataset' && source.versions) {
    const done = new Set(snapshots.map((s) => s.versionId))

    const pending = source.versions
      .filter((v) => !done.has(v.id))
      .slice(0, VERSIONS_PER_PASS)

    for (const version of pending) {
      const rows = await asExporter(
        conn,
        workspaceId,
        exporterUserId,
        version.rows,
      )

      columns = version.columns
      const files = await writeFiles(deps, workspaceId, dir, columns, rows)

      const committed = await commitLakeTable(conn, {
        schema,
        tableName,
        dir,
        columns,
        files,
        author: version.author,
        message: `Saved version "${version.label}"`,
        comment: source.comment,
        columnComments: columnComments(version.labels, columns),
        extraInfo: JSON.stringify({
          versionId: version.id,
          versionLabel: version.label,
          savedBy: version.author,
          savedAt: version.createdAt,
        }),
      })

      snapshots.push({
        versionId: version.id,
        label: version.label,
        snapshotId: committed.snapshotId,
      })
      snapshotId = committed.snapshotId
      tableId = committed.tableId
      rowCount = committed.rowCount
      byteSize = committed.byteSize
      fileCount = files.length
    }

    if (pending.length === 0) {
      await conn.query(
        `UPDATE api.lake_tables SET source_fingerprint = $2, format = $3, updated_at = now() WHERE id = $1`,
        [knownRow?.id, source.fingerprint, LAKE_FORMAT],
      )

      return false
    }
  } else {
    const rows = await asExporter(
      conn,
      workspaceId,
      exporterUserId,
      source.rows,
    )

    const files = await writeFiles(deps, workspaceId, dir, source.columns, rows)

    const committed = await commitLakeTable(conn, {
      schema,
      tableName,
      dir,
      columns: source.columns,
      files,
      author: 'Sheetbase',
      message: source.message,
      comment: source.comment,
      columnComments: columnComments(source.labels, source.columns),
    })

    snapshotId = committed.snapshotId
    tableId = committed.tableId
    rowCount = committed.rowCount
    byteSize = committed.byteSize
    fileCount = files.length
  }

  if (rebuild && knownRow) {
    aliases = [
      ...new Set([
        ...(input.knownRow?.aliases ?? []),
        input.knownRow?.table_name ?? '',
      ]),
    ].filter((a) => a && a !== tableName)
  }

  if (aliases.length > 0) {
    await createAliasViews(conn, schema, tableName, aliases)
  }

  const labels = (versionLabels: LakeLabel[]) =>
    columns.map((c) => {
      const meta = versionLabels.find((l) => l.key === c.name)

      return {
        name: c.name,
        type: c.type,
        label: meta?.label ?? c.name,
        unit: meta?.unit ?? null,
        description: meta?.description ?? null,
      }
    })

  const lastVersion = source.versions?.at(-1)

  const complete =
    source.kind === 'dataset' &&
    source.versions &&
    snapshots.length < source.versions.length
      ? null
      : source.fingerprint

  const upsert = await conn.query<{ id: string }>(
    `INSERT INTO api.lake_tables
       (workspace_id, source_kind, source_key, source_label, table_name, status, row_count, byte_size,
        file_count, columns, snapshots, ducklake_table_id, snapshot_id, source_fingerprint,
        last_snapshot_at, last_error, format, storage_dir, aliases)
     VALUES ($1, $2, $3, $4, $5, 'ready', $6, $7, $8, $9::jsonb, $10::jsonb, $11, $12, $13, now(), NULL, $14, $15, $16)
     ON CONFLICT (workspace_id, table_name) DO UPDATE SET
       source_label = EXCLUDED.source_label, status = 'ready', row_count = EXCLUDED.row_count,
       byte_size = EXCLUDED.byte_size, file_count = EXCLUDED.file_count, columns = EXCLUDED.columns,
       snapshots = EXCLUDED.snapshots, ducklake_table_id = EXCLUDED.ducklake_table_id,
       snapshot_id = EXCLUDED.snapshot_id, source_fingerprint = EXCLUDED.source_fingerprint,
       last_snapshot_at = now(), last_error = NULL, format = EXCLUDED.format,
       storage_dir = EXCLUDED.storage_dir, aliases = EXCLUDED.aliases, updated_at = now()
     RETURNING id`,
    [
      workspaceId,
      source.kind,
      source.key,
      source.label,
      tableName,
      rowCount,
      byteSize,
      fileCount,
      JSON.stringify(labels(lastVersion?.labels ?? source.labels)),
      JSON.stringify(snapshots),
      tableId,
      snapshotId,
      complete,
      LAKE_FORMAT,
      dir,
      aliases,
    ],
  )

  await publishIceberg(deps, conn, {
    workspaceId,
    schema,
    source,
    tableName,
    dir,
    tableId,
  })

  await conn.query(
    `SELECT internal.emit_change_event_as_actor($1, $2, 'lake_table', $3, 'update', NULL, NULL, $4::jsonb)`,
    [
      exporterUserId,
      workspaceId,
      upsert.rows[0].id,
      JSON.stringify({
        action: 'lake-table-updated',
        tableName,
        label: source.label,
        rowCount,
        snapshotId,
      }),
    ],
  )

  return true
}

// What an outside loader (a Phlo or dlt source) needs to treat a table right:
// whether it holds current rows or saved versions, and which column names a
// row. Readers fall back to the table comment for tables written before this.
export function icebergProperties(source: LakeSource) {
  const columns = (source.versions?.at(-1)?.columns ?? source.columns).map(
    (c) => c.name,
  )

  const properties = new Map<string, string>([['sheetbase.kind', source.kind]])

  if (columns.includes('row_id'))
    properties.set('sheetbase.primary-key', 'row_id')
  else if (columns.includes('id')) properties.set('sheetbase.primary-key', 'id')

  return Object.fromEntries(properties)
}

// Iceberg metadata is written after the DuckLake commit and never fails the
// table: if it cannot be written the table stays readable as DuckLake and the
// reason is kept for the settings page.
async function publishIceberg(
  deps: LakeRefreshDeps,
  conn: LakeConnection,
  input: {
    workspaceId: string
    schema: string
    source: LakeSource
    tableName: string
    dir: string
    tableId: number
  },
): Promise<void> {
  const { workspaceId, tableName, source } = input

  try {
    const latest = source.versions?.at(-1)
    const labels = latest?.labels ?? source.labels

    const columns = (latest?.columns ?? source.columns).map((c) => {
      const found = labels.find((l) => l.key === c.name)

      return found ? columnComment(found) : null
    })

    const metadata = await writeIcebergMetadata(conn, deps.storage, {
      baseUrl: deps.baseUrl,
      workspaceId,
      schema: input.schema,
      tableId: input.tableId,
      dir: input.dir,
      comment: source.comment,
      columnDocs: columns,
      properties: icebergProperties(source),
    })

    await conn.query(
      `UPDATE api.lake_tables SET iceberg_metadata = $3, iceberg_error = NULL
        WHERE workspace_id = $1 AND table_name = $2`,
      [workspaceId, tableName, metadata],
    )
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    logger.warn('iceberg metadata failed', {
      workspaceId,
      tableName,
      error: message,
    })
    await conn
      .query(
        `UPDATE api.lake_tables SET iceberg_error = $3
          WHERE workspace_id = $1 AND table_name = $2`,
        [workspaceId, tableName, message.slice(0, 500)],
      )
      .catch(() => undefined)
  }
}
