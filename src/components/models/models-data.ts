import { useQuery } from '@tanstack/react-query'
import { t } from '#/copy'
import { pipelineJsonObjectSchema } from '#/lib/pipelines/types'

import type { DataClient } from '#/lib/data-client'
import {
  listCanonicalDatasetSchemaDefinitions,
  listCanonicalDatasetSchemaVersions,
  listCanonicalDatasetSchemaVersionFields,
} from '#/lib/dataset-schema-definition-rpc'
import type {
  CanonicalDatasetSchemaDefinition,
  CanonicalDatasetSchemaField,
  CanonicalDatasetSchemaVersion,
} from '#/lib/dataset-schema-definition-rpc'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  displayModelFieldValue,
  fetchModelFields,
  modelFieldValuesFromInput,
  parseModelFieldInput,
  validateModelFieldValue,
} from '#/lib/model-fields'
import type { ModelFieldDefinition } from '#/lib/model-fields'
import { fetchModelRules } from '#/lib/model-rules'
import { fetchMyProjectAssignments } from '#/lib/workspace-access'
import type { ModelRule } from '#/lib/model-rules'
import { fetchRecordTimeline } from '#/lib/sign-002'
import type { TimelineEventWire } from '#/lib/sign-002'
import { delimitedHeaderLine, delimitedRowLine } from '#/lib/export/delimited'
import type { ExportField, ExportRow } from '#/lib/export/delimited'
import { listByIds } from '#/lib/chunk-ids'
import {
  BUILT_IN_MODELS,
  countBuiltInModelObjects,
} from '#/lib/built-in-models'
import { toneOf } from '#/lib/status-tone'

export interface ModelRow extends CanonicalDatasetSchemaDefinition {
  kind: 'record' | 'dataset' | 'builtin'
  recordCount?: number

  idPattern?: string

  parent_key?: string | null
  parentName?: string | null

  objectNoun?: string
  versions: CanonicalDatasetSchemaVersion[]
  latestVersion: CanonicalDatasetSchemaVersion | null

  publishedVersion: CanonicalDatasetSchemaVersion | null
  fieldCount: number
  datasetCount: number
}

export function modelStatus(lifecycle: string) {
  switch (lifecycle) {
    case 'active':
    case 'published':
      return { tone: toneOf('published'), label: 'Published' } as const
    case 'draft':
      return { tone: toneOf('draft'), label: 'Draft' } as const
    case 'retired':
      return { tone: toneOf('retired'), label: 'Retired' } as const
    default:
      return {
        tone: 'none',
        label:
          lifecycle.charAt(0).toUpperCase() +
          lifecycle.slice(1).replace(/_/g, ' '),
      } as const
  }
}

export const modelsQueryKeys = {
  list: ['ui-port', 'models', 'list'] as const,
  versions: (modelId: string) =>
    ['ui-port', 'models', 'versions', modelId] as const,
  fields: (versionId: string) =>
    ['ui-port', 'models', 'fields', versionId] as const,
  versionFields: (versionIds: string[]) =>
    ['ui-port', 'models', 'version-fields', versionIds.join(',')] as const,
  datasets: (modelId: string) =>
    ['ui-port', 'models', 'datasets', modelId] as const,
}

export function buildModelRows(
  definitions: CanonicalDatasetSchemaDefinition[],
  versions: CanonicalDatasetSchemaVersion[],
  fields: { schema_version_id: string }[],
  datasets: { schema_version_id: string }[],
): ModelRow[] {
  const bySchema = new Map<string, CanonicalDatasetSchemaVersion[]>()

  for (const v of versions) {
    const list = bySchema.get(v.schema_id) ?? []
    list.push(v)
    bySchema.set(v.schema_id, list)
  }

  for (const list of bySchema.values())
    list.sort((a, b) => b.version - a.version)
  const fieldCounts = new Map<string, number>()

  for (const f of fields)
    fieldCounts.set(
      f.schema_version_id,
      (fieldCounts.get(f.schema_version_id) ?? 0) + 1,
    )
  const datasetCounts = new Map<string, number>()

  for (const d of datasets)
    datasetCounts.set(
      d.schema_version_id,
      (datasetCounts.get(d.schema_version_id) ?? 0) + 1,
    )

  return definitions.map((d) => {
    const list = bySchema.get(d.id) ?? []

    const published = list.find((v) => v.lifecycle === 'active') ?? null
    const reported = published ?? list.at(0) ?? null

    return {
      ...d,
      parentName: d.parent_id
        ? (definitions.find((other) => other.id === d.parent_id)?.name ?? null)
        : null,
      kind: 'dataset',
      versions: list,
      latestVersion: list.at(0) ?? null,
      publishedVersion: published,
      fieldCount: reported ? (fieldCounts.get(reported.id) ?? 0) : 0,
      datasetCount: reported ? (datasetCounts.get(reported.id) ?? 0) : 0,
    }
  })
}

export function useModels(client: DataClient = notebookDataClient) {
  return useQuery({
    queryKey: modelsQueryKeys.list,
    queryFn: async (): Promise<ModelRow[]> => {
      const [
        definitions,
        recordModels,
        recordVersions,
        records,
        builtInFields,
        builtInCounts,
      ] = await Promise.all([
        listCanonicalDatasetSchemaDefinitions(client),
        client.list<
          WorkspaceRecordModel & { created_by_user_id: string | null }
        >('record_models', '?order=name.asc'),
        client.list<{
          id: string
          model_id: string
          version: number
          revision: number
          lifecycle: string
          published_at: string | null
          definition: { fields: { lifecycle: string }[] }
        }>('record_model_versions', '?order=version.desc'),
        client.list<{ kind: string; model_version_id: string | null }>(
          'records',
          '?deleted_at=is.null&select=kind,model_version_id',
        ),
        client.list<{ kind: string; updated_at: string }>(
          'record_field_definitions',
          `?kind=in.(${BUILT_IN_MODELS.map((m) => m.key).join(',')})&lifecycle=eq.active&select=kind,updated_at`,
        ),
        Promise.all(
          BUILT_IN_MODELS.map((m) =>
            countBuiltInModelObjects(client, m).catch(() => 0),
          ),
        ),
      ])

      const typedHosts = (
        await Promise.all(
          ['projects', 'instruments'].map((table) =>
            client
              .list<{ model_version_id: string }>(
                table,
                '?model_version_id=not.is.null&select=model_version_id',
              )
              .catch(() => []),
          ),
        )
      ).flat()

      const pinned = [...records, ...typedHosts]

      const versions = await client.list<CanonicalDatasetSchemaVersion>(
        'dataset_schema_versions',
        '?select=id,schema_id,version,revision,lifecycle,published_at&order=version.desc',
      )

      const reportedVersionIds = definitions
        .map((d) => {
          const own = versions.filter((v) => v.schema_id === d.id)

          const reported =
            own.find((v) => v.lifecycle === 'active') ?? own.at(0)

          return reported?.id
        })
        .filter((id): id is string => Boolean(id))

      const groups: string[][] = []

      for (let i = 0; i < reportedVersionIds.length; i += 12)
        groups.push(reportedVersionIds.slice(i, i + 12))

      const [fieldGroups, datasetGroups] = await Promise.all([
        Promise.all(
          groups.map((ids) =>
            client.list<{ field_id: string; schema_version_id: string }>(
              'dataset_schema_version_fields',
              `?schema_version_id=in.(${ids.join(',')})&select=field_id,schema_version_id`,
            ),
          ),
        ),
        Promise.all(
          groups.map((ids) =>
            client.list<{ id: string; schema_version_id: string }>(
              'datasets',
              `?schema_version_id=in.(${ids.join(',')})&select=id,schema_version_id`,
            ),
          ),
        ),
      ])

      const fields = fieldGroups.flat()
      const datasets = datasetGroups.flat()

      const modelsByKey = new Map(
        recordModels.map((model) => [model.key, model]),
      )

      const rootOf = (key: string): string => {
        const seen = new Set<string>()
        let current = key

        for (;;) {
          const parent = modelsByKey.get(current)?.parent_key

          if (!parent || seen.has(current)) return current
          seen.add(current)
          current = parent
        }
      }

      const modelRows = recordModels.map((model): ModelRow => {
        const own = recordVersions.filter(
          (version) => version.model_id === model.id,
        )

        const published = own.find(
          (version) => version.lifecycle === 'published',
        )

        const reported = published ?? own.at(0)

        const versionRows = own.map((version) => ({
          ...version,
          schema_id: model.id,
        }))

        return {
          ...model,
          id: model.key,
          kind: 'record',

          display_id: null,
          idPattern: `${model.identifier_prefix}-####`,
          versions: versionRows,
          latestVersion: versionRows.at(0) ?? null,
          publishedVersion:
            versionRows.find((version) => version.lifecycle === 'published') ??
            null,
          lifecycle: model.lifecycle,
          fieldCount:
            reported?.definition.fields.filter(
              (field) => field.lifecycle === 'active',
            ).length ?? 0,
          datasetCount: 0,
          parentName: model.parent_key
            ? (recordModels.find((other) => other.key === model.parent_key)
                ?.name ??
              BUILT_IN_MODELS.find((m) => m.key === model.parent_key)?.name ??
              model.parent_key)
            : null,
          objectNoun:
            BUILT_IN_MODELS.find(
              (m) => m.key === rootOf(model.key),
            )?.name.toLowerCase() ?? 'record',

          recordCount: model.parent_key
            ? pinned.filter(
                (row) =>
                  row.model_version_id !== null &&
                  own.some((version) => version.id === row.model_version_id),
              ).length
            : records.filter((record) => record.kind === model.key).length,
        }
      })

      const builtInRows = BUILT_IN_MODELS.map((m, index): ModelRow => {
        const own = builtInFields.filter((field) => field.kind === m.key)

        return {
          id: m.key,
          key: m.key,
          name: m.name,
          description: m.description,
          lifecycle: 'published',
          display_id: null,
          idPattern: `${m.idPrefix}-####`,
          created_at: '',
          updated_at:
            own
              .map((field) => field.updated_at)
              .sort()
              .at(-1) ?? '',
          created_by_user_id: null,
          kind: 'builtin',
          versions: [],
          latestVersion: null,
          publishedVersion: null,

          fieldCount: m.standardFields.length + own.length,
          datasetCount: 0,
          recordCount: builtInCounts[index] ?? 0,
        }
      })

      return [
        ...builtInRows,
        ...buildModelRows(definitions, versions, fields, datasets),
        ...modelRows,
      ]
    },
    staleTime: 15_000,
  })
}

export function useModelDefinition(
  modelId: string,
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: ['ui-port', 'models', 'definition', modelId],
    queryFn: () =>
      client
        .list<CanonicalDatasetSchemaDefinition>(
          'dataset_schema_definitions',
          `?id=eq.${modelId}&select=id,key,name,display_id,description,parent_id,lifecycle,created_at,updated_at`,
        )
        .then((rows) => rows[0] ?? null),
    staleTime: 15_000,
  })
}

export function useModelVersions(
  modelId: string,
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: modelsQueryKeys.versions(modelId),
    queryFn: () => listCanonicalDatasetSchemaVersions(client, modelId),
    staleTime: 15_000,
  })
}

export function useModelFields(
  versionId: string | undefined,
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: modelsQueryKeys.fields(versionId ?? ''),
    queryFn: () =>
      versionId
        ? listCanonicalDatasetSchemaVersionFields(client, versionId)
        : [],
    enabled: Boolean(versionId),
    staleTime: 15_000,
  })
}

export type ModelVersionField = CanonicalDatasetSchemaField & {
  schema_version_id: string
}

export function useModelVersionFields(
  versionIds: string[],
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: modelsQueryKeys.versionFields(versionIds),
    queryFn: () =>
      versionIds.length
        ? listByIds(versionIds, (inList) =>
            client.list<ModelVersionField>(
              'dataset_schema_version_fields',
              `?schema_version_id=in.(${inList})&select=field_id,schema_version_id,key,label,description,logical_type,nullable,default_value,quantity,validation,category,relationship,cardinality,lifecycle,display_order&order=display_order.asc`,
            ),
          ).then((fields) =>
            fields.sort((a, b) => a.display_order - b.display_order),
          )
        : Promise.resolve([]),
    enabled: versionIds.length > 0,
    staleTime: 15_000,
  })
}

export interface ModelDatasetUse {
  id: string
  schema_version_id: string
  name: string | null
  display_id: string | null
  archived_at: string | null
  updated_at: string
}

export function useModelDatasets(
  versionIds: string[],
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: [...modelsQueryKeys.datasets(versionIds.join(',')), versionIds],
    queryFn: async () =>
      (
        await listByIds(versionIds, (inList) =>
          client.list<ModelDatasetUse>(
            'datasets',
            `?schema_version_id=in.(${inList})&select=id,schema_version_id,name,display_id,archived_at,updated_at&order=updated_at.desc`,
          ),
        )
      ).sort((a, b) => b.updated_at.localeCompare(a.updated_at)),
    enabled: versionIds.length > 0,
    staleTime: 15_000,
  })
}

export type { CanonicalDatasetSchemaField, CanonicalDatasetSchemaVersion }

export interface WorkspaceRecordModel {
  id: string
  workspace_id: string
  key: string
  name: string
  description: string | null
  identifier_prefix: string

  parent_key?: string | null

  is_registry?: boolean

  registry_key_fields?: string[]

  registry_sequence_field?: string | null

  registry_lot_kind?: string | null
  lifecycle: string
  current_version: number
  created_at: string
  updated_at: string
}

export interface ModelKindRef {
  key: string
  label: string
  identity_table: string
  record_kind: string | null
}

export interface RecordModelRecord {
  id: string
  identifier: string
  title: string
  kind: string
  status: string
  custom_fields: ReturnType<typeof pipelineJsonObjectSchema.parse> | null
  properties: ReturnType<typeof pipelineJsonObjectSchema.parse> | null
  tags: string[]
  created_at: string
  updated_at: string
  archived_at: string | null
  metadata_version?: number
  model_version_id?: string | null
  model_version?: { version: number } | null
}

function decodeRecordModelValues(record: RecordModelRecord): RecordModelRecord {
  return {
    ...record,
    custom_fields: pipelineJsonObjectSchema
      .nullable()
      .parse(record.custom_fields),
    properties: pipelineJsonObjectSchema.nullable().parse(record.properties),
  }
}

export const recordModelQueryKeys = {
  model: (key: string) => ['ui-port', 'record-models', 'model', key] as const,
  kind: (key: string) => ['ui-port', 'record-models', 'kind', key] as const,
  fields: (key: string) => ['ui-port', 'record-models', 'fields', key] as const,
  records: (key: string) =>
    ['ui-port', 'record-models', 'records', key] as const,
}

const WORKSPACE_MODEL_COLUMNS =
  'id,workspace_id,key,name,description,identifier_prefix,parent_key,is_registry,registry_key_fields,registry_sequence_field,registry_lot_kind,lifecycle,current_version,created_at,updated_at'

const RECORD_MODEL_RECORD_COLUMNS =
  'id,identifier,title,kind,status,custom_fields,properties,tags,created_at,updated_at,archived_at,metadata_version,model_version_id,model_version:record_model_versions(version)'

export function useWorkspaceRecordModel(
  key: string,
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: recordModelQueryKeys.model(key),
    queryFn: () =>
      client
        .list<WorkspaceRecordModel>(
          'record_models',
          `?key=eq.${encodeURIComponent(key)}&select=${WORKSPACE_MODEL_COLUMNS}`,
        )
        .then((rows) => rows[0] ?? null),
    enabled: Boolean(key),
    staleTime: 15_000,
  })
}

export function useBuiltInModelKind(
  key: string,
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: recordModelQueryKeys.kind(key),
    queryFn: () =>
      client
        .list<ModelKindRef>(
          'model_kinds',
          `?key=eq.${encodeURIComponent(key)}&select=key,label,identity_table,record_kind`,
        )
        .then((rows) => rows[0] ?? null),
    enabled: Boolean(key),
    staleTime: 60_000,
  })
}

export function useRecordModelFields(
  key: string,
  client: DataClient = notebookDataClient,
  versionId?: string,
) {
  return useQuery({
    queryKey: [...recordModelQueryKeys.fields(key), versionId ?? 'current'],
    queryFn: () => fetchModelFields(client, key, Boolean(versionId), versionId),
    enabled: Boolean(key),
    staleTime: 15_000,
  })
}

export function useRecordModelRecords(
  key: string,
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: recordModelQueryKeys.records(key),
    queryFn: () =>
      client
        .list<RecordModelRecord>(
          'records',
          `?kind=eq.${encodeURIComponent(key)}&deleted_at=is.null&order=updated_at.desc&select=${RECORD_MODEL_RECORD_COLUMNS}`,
        )
        .then((rows) => rows.map(decodeRecordModelValues)),
    enabled: Boolean(key),
    staleTime: 15_000,
  })
}

type BuiltInKindSurface =
  | '/samples'
  | '/materials'
  | '/protocols'
  | '/experiments'
  | '/templates'
  | '/models'

export const BUILT_IN_KIND_SURFACES = new Map<
  string,
  { to: BuiltInKindSurface; label: string }
>([
  ['sample', { to: '/samples', label: 'Samples' }],
  ['material', { to: '/materials', label: 'Materials' }],
  ['protocol_template', { to: '/protocols', label: 'Protocols' }],
  ['experiment', { to: '/experiments', label: 'Experiments' }],
  ['notebook_template', { to: '/templates', label: 'Templates' }],
])

export function recordFieldValue(
  record: Pick<RecordModelRecord, 'custom_fields' | 'properties'>,
  fieldName: string,
) {
  const custom = record.custom_fields?.[fieldName]

  if (custom !== undefined) return custom

  return record.properties?.[fieldName]
}

export function buildRecordSearchText(
  record: RecordModelRecord,
  fields: ModelFieldDefinition[],
): string {
  return [
    record.identifier,
    record.title,
    record.status,
    ...fields.map((field) =>
      displayModelFieldValue(field, recordFieldValue(record, field.fieldName)),
    ),
  ]
    .join(' ')
    .toLowerCase()
}

export interface RecordModelFilters {
  q?: string
  status?: string
  fieldName?: string
  fieldValue?: string
}

export function filterRecordModelRecords(
  records: RecordModelRecord[],
  fields: ModelFieldDefinition[],
  filters: RecordModelFilters,
): RecordModelRecord[] {
  const q = (filters.q ?? '').trim().toLowerCase()
  const query = q ? new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) : null
  const status = filters.status ?? ''
  const field = fields.find((f) => f.fieldName === filters.fieldName) ?? null
  const fieldValue = (filters.fieldValue ?? '').trim().toLowerCase()

  return records.filter((record) => {
    if (status && record.status !== status) return false

    if (field && fieldValue) {
      const shown = displayModelFieldValue(
        field,
        recordFieldValue(record, field.fieldName),
      ).toLowerCase()

      if (!shown.includes(fieldValue)) return false
    }

    if (query && !query.test(buildRecordSearchText(record, fields)))
      return false

    return true
  })
}

export function recordStatusOptions(records: RecordModelRecord[]): string[] {
  return [
    ...new Set(records.flatMap((r) => (r.status ? [r.status] : []))),
  ].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
}

export function recordModelCsv(
  records: RecordModelRecord[],
  fields: ModelFieldDefinition[],
): string {
  const exportFields: ExportField[] = [
    {
      id: '__identifier',
      key: 'identifier',
      label: 'ID',
      logicalType: 'text',
      nullable: false,
      unit: null,
    },
    {
      id: '__title',
      key: 'title',
      label: 'Name',
      logicalType: 'text',
      nullable: false,
      unit: null,
    },
    {
      id: '__status',
      key: 'status',
      label: 'Status',
      logicalType: 'text',
      nullable: false,
      unit: null,
    },
    ...fields.map((field) => ({
      id: `field:${field.fieldName}`,
      key: field.fieldName,
      label: field.label,
      logicalType: field.logicalType,
      nullable: field.nullable,
      unit: null,
    })),
  ]

  const rows: ExportRow[] = records.map((record) => ({
    rowId: record.id,
    revision: '',
    values: {
      __identifier: record.identifier,
      __title: record.title,
      __status: record.status,
      ...Object.fromEntries(
        fields.map((field) => {
          const shown = displayModelFieldValue(
            field,
            recordFieldValue(record, field.fieldName),
            undefined,
            { exact: true },
          )

          return [`field:${field.fieldName}`, shown === '—' ? '' : shown]
        }),
      ),
    },
  }))

  return [
    delimitedHeaderLine(exportFields, ','),
    ...rows.map((row) => delimitedRowLine(exportFields, row, ',')),
  ].join('\n')
}

export interface RecordModelProject {
  id: string
  key: string
  title: string
}

export interface RecordModelUsedBy {
  linkType: string
  createdAt: string
  source: {
    id: string
    identifier: string
    title: string
    kind: string
  } | null
}

export const recordModelDetailQueryKeys = {
  rules: (key: string) => ['ui-port', 'record-models', 'rules', key] as const,
  projects: ['ui-port', 'record-models', 'projects'] as const,
  record: (id: string) => ['ui-port', 'record-models', 'record', id] as const,
  usedBy: (id: string) => ['ui-port', 'record-models', 'used-by', id] as const,
  timeline: (id: string) =>
    ['ui-port', 'record-models', 'timeline', id] as const,
}

export function useModelRules(
  key: string,
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: recordModelDetailQueryKeys.rules(key),
    queryFn: () => fetchModelRules(client, key),
    enabled: Boolean(key),
    staleTime: 30_000,
  })
}

export function useRecordModelProjects(
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: recordModelDetailQueryKeys.projects,
    queryFn: async () => {
      const [rows, assignments] = await Promise.all([
        client.list<RecordModelProject>(
          'projects',
          '?select=id,key,title&archived_at=is.null&order=created_at.asc',
        ),
        fetchMyProjectAssignments(client),
      ])

      const writable = new Set(
        assignments.filter((a) => a.can_edit).map((a) => a.project_id),
      )

      return rows.filter((row) => writable.has(row.id))
    },
    staleTime: 60_000,
  })
}

export function useRecordModelRecord(
  recordId: string,
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: recordModelDetailQueryKeys.record(recordId),
    queryFn: () =>
      client
        .list<RecordModelRecord>(
          'records',
          `?id=eq.${encodeURIComponent(recordId)}&select=${RECORD_MODEL_RECORD_COLUMNS}`,
        )
        .then((rows) => rows.map(decodeRecordModelValues))
        .then((rows) => rows[0] ?? null),
    enabled: Boolean(recordId),
    staleTime: 15_000,
  })
}

export function useRecordModelUsedBy(
  recordId: string,
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: recordModelDetailQueryKeys.usedBy(recordId),
    queryFn: async () => {
      const rows = await client.list<{
        link_type: string
        created_at: string
        source: RecordModelUsedBy['source']
      }>(
        'record_links',
        `?target_record_id=eq.${encodeURIComponent(recordId)}&select=link_type,created_at,source:source_record_id(id,identifier,title,kind)&order=created_at.desc`,
      )

      return rows.map((row): RecordModelUsedBy => ({
        linkType: row.link_type,
        createdAt: row.created_at,
        source: row.source,
      }))
    },
    enabled: Boolean(recordId),
    staleTime: 15_000,
  })
}

export function useRecordModelTimeline(
  recordId: string,
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: recordModelDetailQueryKeys.timeline(recordId),
    queryFn: () => fetchRecordTimeline(client, recordId),
    enabled: Boolean(recordId),
    staleTime: 15_000,
  })
}

export function recordModelNextIdentifier(
  prefix: string,
  records: Pick<RecordModelRecord, 'identifier'>[],
): string {
  const highest = records.reduce((max, record) => {
    const match = /-(\d+)$/.exec(record.identifier)

    return match ? Math.max(max, Number(match[1])) : max
  }, 0)

  return `${prefix}-${String(highest + 1).padStart(4, '0')}`
}

export function modelFieldInputErrors(
  fields: ModelFieldDefinition[],
  values: Record<string, string | boolean>,
) {
  const errors: Record<string, string> = {}

  for (const field of fields) {
    const fallback = field.logicalType === 'boolean' ? false : ''
    const raw = values[field.fieldName] ?? fallback

    if (
      raw === '' &&
      field.defaultValue !== null &&
      field.defaultValue !== undefined
    )
      continue
    const parsed = parseModelFieldInput(field, raw)
    const error = validateModelFieldValue(field, parsed)

    if (error) errors[field.fieldName] = typedValueError(field, error)
  }

  return errors
}

function typedValueError(field: ModelFieldDefinition, error: string): string {
  if (error !== 'invalid_value') return error

  if (field.logicalType === 'duration')
    return t('library.models.builtInModelFields.durationInvalid')

  if (field.logicalType === 'time')
    return t('library.models.builtInModelFields.timeInvalid')

  if (field.logicalType === 'well')
    return t('library.models.builtInModelFields.wellInvalid')

  return error
}

const MODEL_FIELD_ERROR_MESSAGES = new Map([
  ['required_value', 'A required value is missing.'],
  ['numeric_validation', 'The value is outside the allowed range.'],
  ['text_validation', 'The text does not match the field’s rules.'],
  ['invalid_value_type', 'The value type does not match the field.'],
  ['invalid_value', 'That value is not allowed.'],
  ['invalid_reference', 'The linked record was not found in this workspace.'],
  ['invalid_person', 'Choose someone in this workspace.'],
  ['wrong_unit', 'That unit measures something else. Use the field’s unit.'],
  ['invalid_category_option', 'That category option is not available.'],
  ['invalid_cardinality', 'The number of values is wrong for this field.'],
])

export function modelFieldErrorMessage(code: string): string {
  if (code.includes(' ')) return code

  return MODEL_FIELD_ERROR_MESSAGES.get(code) ?? `Couldn’t save (${code}).`
}

export function buildRecordModelCustomFields(
  fields: ModelFieldDefinition[],
  values: Record<string, string | boolean>,
) {
  return modelFieldValuesFromInput(fields, values, true)
}

export function laterAddedModelFields(
  fields: ModelFieldDefinition[],
  record: Pick<
    RecordModelRecord,
    'created_at' | 'custom_fields' | 'properties'
  >,
): ModelFieldDefinition[] {
  const created = Date.parse(record.created_at)

  if (!Number.isFinite(created)) return []

  return fields.filter((field) => {
    if (!field.createdAt) return false
    const fieldCreated = Date.parse(field.createdAt)

    if (!Number.isFinite(fieldCreated) || fieldCreated <= created) return false

    return recordFieldValue(record, field.fieldName) === undefined
  })
}

export type { TimelineEventWire, ModelRule }
