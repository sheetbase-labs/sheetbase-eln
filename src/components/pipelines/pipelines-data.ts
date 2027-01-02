import { queryOptions, useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { formatDate } from '#/lib/format-date'

import type { Tone } from '#/components/ui/status'
import type { WorkspaceMemberIdentity } from '#/components/projects/project-data'
import { DataClientError } from '#/lib/data-client'
import type { DataClient } from '#/lib/data-client'
import { stableJson } from '#/lib/dataset-schema-draft'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  executePipelineRun,
  getPipelineDefinition,
  listPipelineDefinitionVersions,
  listPipelineDefinitions,
  listPipelineRunLogs,
  getRunForDatasetVersion,
  listLatestReproductions,
  listPipelineReproductions,
  listPipelineRunOutputs,
  listPipelineRunPrompts,
  listPipelineRuns,
  listPipelineSchedules,
  listScheduleActivity,
  listScheduleRuns,
  startPipelineRun,
} from '#/lib/pipelines/data'
import type { StartPipelineRunInput } from '#/lib/pipelines/data'
import { PARAMETER_TYPES, pipelineJsonValueSchema } from '#/lib/pipelines/types'
import type { PipelineDraftContext } from '#/lib/ai-pipeline-draft'
import type {
  PipelineDefinitionVersionWire,
  PipelineDefinitionWire,
  PipelineRunLogWire,
  PipelineRunOutputWire,
  PipelineRunPromptWire,
  PipelineRunStatus,
  PipelineRunWire,
  PipelineScheduleWire,
} from '#/lib/pipelines/types'
import { listByIds } from '#/lib/chunk-ids'
import { registerLiveKeys } from '#/lib/live-keys'
import { runNumbers } from '#/lib/pipelines/run-steps'
import { toneOf } from '#/lib/status-tone'

interface PipelineStatus {
  tone: Tone
  label: string
}

export function runStatus(status: PipelineRunStatus): PipelineStatus {
  switch (status) {
    case 'running':
      return { tone: toneOf('running'), label: 'Running' }
    case 'waiting':
      return { tone: toneOf('waiting'), label: 'Waiting for a person' }
    case 'succeeded':
      return { tone: toneOf('succeeded'), label: 'Succeeded' }
    case 'failed':
      return { tone: toneOf('failed'), label: 'Failed' }
    case 'cancelled':
      return { tone: toneOf('cancelled'), label: 'Cancelled' }
    default:
      return { tone: 'none', label: status }
  }
}

export function versionStatus(
  lifecycle: PipelineDefinitionVersionWire['lifecycle'],
): PipelineStatus {
  switch (lifecycle) {
    case 'published':
      return { tone: toneOf('published'), label: 'Published' }
    case 'draft':
      return { tone: toneOf('draft'), label: 'Draft' }
    case 'retired':
      return { tone: toneOf('retired'), label: 'Retired' }
    default:
      return { tone: 'none', label: lifecycle }
  }
}

export function definitionStatus(
  lifecycle: string,
  versions: readonly Pick<PipelineDefinitionVersionWire, 'lifecycle'>[],
): PipelineStatus {
  if (lifecycle !== 'active') return { tone: 'stored', label: 'Retired' }

  return versions.some((v) => v.lifecycle === 'published')
    ? { tone: 'ok', label: 'Published' }
    : { tone: 'draft', label: 'Draft' }
}

export function runDuration(run: PipelineRunWire): string {
  if (!run.finished_at) return '—'

  const ms =
    new Date(run.finished_at).getTime() - new Date(run.started_at).getTime()

  if (ms < 1000) return `${ms} ms`

  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`

  return `${Math.round(ms / 60_000)} min`
}

export function currentVersion(
  versions: PipelineDefinitionVersionWire[],
): PipelineDefinitionVersionWire | undefined {
  return (
    versions.find((v) => v.lifecycle === 'published') ??
    versions.find((v) => v.lifecycle === 'draft') ??
    versions[0]
  )
}

export function draftVersion(
  versions: PipelineDefinitionVersionWire[],
): PipelineDefinitionVersionWire | undefined {
  return versions.find((v) => v.lifecycle === 'draft')
}

export interface PipelineListRow extends PipelineDefinitionWire {
  versions: PipelineDefinitionVersionWire[]
  current: PipelineDefinitionVersionWire | undefined
  draft: PipelineDefinitionVersionWire | undefined
  runCount: number
  lastRun: PipelineRunWire | undefined

  recentRuns: PipelineRunWire[]
}

export function buildPipelineRows(
  definitions: PipelineDefinitionWire[],
  versions: PipelineDefinitionVersionWire[],
  runs: PipelineRunWire[],
): PipelineListRow[] {
  const byDefinition = new Map<string, PipelineDefinitionVersionWire[]>()

  for (const v of versions) {
    const list = byDefinition.get(v.definition_id) ?? []
    list.push(v)
    byDefinition.set(v.definition_id, list)
  }

  const runsByVersion = new Map<string, PipelineRunWire[]>()

  for (const r of runs) {
    const list = runsByVersion.get(r.definition_version_id) ?? []
    list.push(r)
    runsByVersion.set(r.definition_version_id, list)
  }

  return definitions.map((d) => {
    const list = (byDefinition.get(d.id) ?? []).sort(
      (a, b) => b.version - a.version,
    )

    const allRuns = list.flatMap((v) => runsByVersion.get(v.id) ?? [])
    allRuns.sort(
      (a, b) =>
        new Date(b.started_at).getTime() - new Date(a.started_at).getTime(),
    )

    return {
      ...d,
      versions: list,
      current: currentVersion(list),
      draft: draftVersion(list),
      runCount: allRuns.length,
      lastRun: allRuns.at(0),
      recentRuns: allRuns.slice(0, 4),
    }
  })
}

export const pipelineDataQueryKeys = {
  list: ['ui-port', 'pipelines', 'list'] as const,
  definition: (id: string) =>
    ['ui-port', 'pipelines', 'definition', id] as const,
  versions: (id: string) => ['ui-port', 'pipelines', 'versions', id] as const,
  runs: (id: string) =>
    ['ui-port', 'pipelines', 'definition-runs', id] as const,
  run: (id: string) => ['ui-port', 'pipelines', 'run', id] as const,
  runLogs: (id: string) => ['ui-port', 'pipelines', 'run-logs', id] as const,
  runPrompts: (id: string) =>
    ['ui-port', 'pipelines', 'run-prompts', id] as const,
  runOutputs: (id: string) =>
    ['ui-port', 'pipelines', 'run-outputs', id] as const,
  reproductions: (id: string) =>
    ['ui-port', 'pipelines', 'reproductions', id] as const,
  latestReproductions: (ids: string[]) =>
    ['ui-port', 'pipelines', 'reproductions-latest', ...ids] as const,
  runDeliveries: (id: string) =>
    ['ui-port', 'pipelines', 'run-deliveries', id] as const,
  schedules: (id: string) => ['ui-port', 'pipelines', 'schedules', id] as const,
  scheduleRuns: (id: string) =>
    ['ui-port', 'pipelines', 'schedule-runs', id] as const,
  scheduleActivity: (id: string) =>
    ['ui-port', 'pipelines', 'schedule-activity', id] as const,
}

/** What one run's page reads besides the run itself. */
export const runPartKeys = (runId: string) => [
  pipelineDataQueryKeys.runLogs(runId),
  pipelineDataQueryKeys.runPrompts(runId),
  pipelineDataQueryKeys.runOutputs(runId),
  pipelineDataQueryKeys.runDeliveries(runId),
  ['ui-port', 'pipelines', 'run-remote-jobs', runId] as const,
]

// A run ends on the server. The page that started it waits for that itself;
// every other open page (reloaded, a schedule's run, a colleague's) hears here.
registerLiveKeys(['pipeline_run'], (event) => [
  pipelineDataQueryKeys.list,
  ['ui-port', 'pipelines', 'definition-runs'],
  ['ui-port', 'pipelines', 'run-numbers'],
  ['ui-port', 'pipelines', 'schedule-runs'],
  ['ui-port', 'pipelines', 'schedule-activity'],
  pipelineDataQueryKeys.run(event.entityUuid),
  ...runPartKeys(event.entityUuid),
])

export function usePipelineRows(client: DataClient = notebookDataClient) {
  return useQuery({
    queryKey: pipelineDataQueryKeys.list,
    queryFn: async (): Promise<PipelineListRow[]> => {
      const definitions = await listPipelineDefinitions(client)

      if (definitions.length === 0) return []

      const [versions, runs] = await Promise.all([
        client.list<PipelineDefinitionVersionWire>(
          'pipeline_definition_versions',
          '?select=id,definition_id,workspace_id,version,lifecycle,configuration_format_version,configuration,revision,created_at,updated_at,created_by_user_id,published_at,published_by_user_id,retired_at,retired_by_user_id,pushed_at,pushed_by_user_id,push_commit&order=version.desc',
        ),
        client.list<PipelineRunWire>(
          'pipeline_runs',
          '?select=id,workspace_id,definition_version_id,trigger_kind,status,attempt,retry_of_run_id,trigger_occurrence_id,schedule_id,input_digest,parameters,input_versions,result,error_code,error_message,started_at,finished_at,actor_user_id,actor_credential_id,created_at&order=started_at.desc&limit=200',
        ),
      ])

      return buildPipelineRows(definitions, versions, runs)
    },
    staleTime: 15_000,
  })
}

const runInputsSchema = z.object({
  inputs: z
    .array(
      z.object({
        name: z.string(),
        required: z
          .boolean()
          .nullish()
          .transform((value) => value ?? false),
        description: z
          .string()
          .nullish()
          .transform((value) => value ?? undefined),
        datasetId: z
          .string()
          .nullish()
          .transform((value) => value ?? undefined),
        schemaId: z
          .string()
          .nullish()
          .transform((value) => value ?? undefined),
      }),
    )
    .catch([]),
  parameters: z
    .array(
      z.object({
        name: z.string(),
        type: z.enum(PARAMETER_TYPES),
        required: z
          .boolean()
          .nullish()
          .transform((value) => value ?? false),
        default: pipelineJsonValueSchema.optional(),
        description: z
          .string()
          .nullish()
          .transform((value) => value ?? undefined),
      }),
    )
    .catch([]),
})

export function declaredRunInputs(version: PipelineDefinitionVersionWire) {
  return runInputsSchema.parse(version.configuration)
}

export function runNeedsDetails(
  version: PipelineDefinitionVersionWire,
): boolean {
  const { inputs, parameters } = declaredRunInputs(version)

  return inputs.length > 0 || parameters.length > 0
}

const INPUTS_ALREADY_FAILED = 'SB045'

/**
 * The database runs the same version on the same inputs once: after a failure
 * it asks for a named retry. A person who presses Run again means exactly that.
 */
async function startOrRetryRun(
  client: DataClient,
  input: StartPipelineRunInput,
): Promise<PipelineRunWire> {
  try {
    return await startPipelineRun(client, input)
  } catch (error) {
    if (
      input.retryOfRunId ||
      !(error instanceof DataClientError) ||
      error.code !== INPUTS_ALREADY_FAILED
    )
      throw error

    const wanted = stableJson([
      input.inputVersions ?? {},
      input.parameters ?? {},
    ])

    const runs = await listPipelineRuns(client, input.definitionVersionId)

    const failed = runs.find(
      (run) =>
        !run.trigger_occurrence_id &&
        stableJson([run.input_versions, run.parameters]) === wanted,
    )

    if (!failed) throw error

    return startPipelineRun(client, { ...input, retryOfRunId: failed.id })
  }
}

export async function startAndExecuteRun(
  input: StartPipelineRunInput,
  onSettled: (outcome: { error?: Error }) => void,
  client: DataClient = notebookDataClient,
): Promise<PipelineRunWire> {
  const started = await startOrRetryRun(client, input)

  void executePipelineRun(started.id).then(
    () => onSettled({}),
    (error) =>
      onSettled({
        error: error instanceof Error ? error : new Error('Execution failed.'),
      }),
  )

  return started
}

export async function resolveRunForWorkItem(
  item: { kind: string; sourceId?: string | null; identifier: string | null },
  client: DataClient = notebookDataClient,
): Promise<string | null> {
  if (item.kind === 'run_waiting' && item.sourceId) {
    const prompts = await client.list<{ run_id: string }>(
      'pipeline_run_prompts',
      `?id=eq.${encodeURIComponent(item.sourceId)}&select=run_id`,
    )

    return prompts.at(0)?.run_id ?? null
  }

  if (item.kind === 'run_failed' && item.identifier) {
    const definitions = await client.list<{ id: string }>(
      'pipeline_definitions',
      `?key=eq.${encodeURIComponent(item.identifier)}&select=id`,
    )

    const definitionId = definitions.at(0)?.id

    if (!definitionId) return null

    const versions = await client.list<{ id: string }>(
      'pipeline_definition_versions',
      `?definition_id=eq.${encodeURIComponent(definitionId)}&select=id`,
    )

    if (versions.length === 0) return null

    const runs = await listByIds(
      versions.map((v) => v.id),
      (ids) =>
        client.list<{ id: string; finished_at: string | null }>(
          'pipeline_runs',
          `?definition_version_id=in.(${ids})&status=eq.failed&order=finished_at.desc&limit=1&select=id,finished_at`,
        ),
    )

    runs.sort((a, b) =>
      (b.finished_at ?? '').localeCompare(a.finished_at ?? ''),
    )

    return runs.at(0)?.id ?? null
  }

  return null
}

export function useDatasetNames(
  datasetIds: string[],
  client: DataClient = notebookDataClient,
) {
  const ids = [...new Set(datasetIds)].sort()

  return useQuery({
    queryKey: ['ui-port', 'pipelines', 'dataset-names', ids] as const,
    queryFn: async (): Promise<Record<string, string>> => {
      const rows = await listByIds(ids, (inList) =>
        client.list<{ id: string; name: string; display_id: string | null }>(
          'datasets',
          `?select=id,name,display_id&id=in.(${inList})`,
        ),
      )

      return Object.fromEntries(
        rows.map((d) => [
          d.id,
          d.display_id ? `${d.display_id} · ${d.name}` : d.name,
        ]),
      )
    },
    enabled: ids.length > 0,
    staleTime: 60_000,
  })
}

export interface RunInputInfo {
  datasetVersionId: string
  datasetId: string
  datasetName: string
  versionLabel: string
}

export function useRunInputs(
  versionIds: string[],
  client: DataClient = notebookDataClient,
) {
  const ids = [...new Set(versionIds)].sort()

  return useQuery({
    queryKey: ['ui-port', 'pipelines', 'run-inputs', ids] as const,
    queryFn: async (): Promise<Record<string, RunInputInfo>> => {
      const versions = await listByIds(ids, (inList) =>
        client.list<{ id: string; dataset_id: string; label: string }>(
          'dataset_versions',
          `?select=id,dataset_id,label&id=in.(${inList})`,
        ),
      )

      const datasets = await listByIds(
        [...new Set(versions.map((v) => v.dataset_id))],
        (inList) =>
          client.list<{ id: string; name: string; display_id: string | null }>(
            'datasets',
            `?select=id,name,display_id&id=in.(${inList})`,
          ),
      )

      const nameOf = new Map(
        datasets.map((d) => [
          d.id,
          d.display_id ? `${d.display_id} · ${d.name}` : d.name,
        ]),
      )

      return Object.fromEntries(
        versions.map((v) => [
          v.id,
          {
            datasetVersionId: v.id,
            datasetId: v.dataset_id,
            datasetName: nameOf.get(v.dataset_id) ?? 'Dataset',
            versionLabel: v.label,
          },
        ]),
      )
    },
    enabled: ids.length > 0,
    staleTime: 60_000,
  })
}

export interface DatasetVersionChoice {
  id: string
  label: string

  datasetId: string
  datasetName: string

  schemaId: string
  schemaName: string
}

/** Each dataset once, by its newest version, ready to pick from. */
export function datasetsOf(
  choices: readonly DatasetVersionChoice[],
): DatasetVersionChoice[] {
  const seen = new Map<string, DatasetVersionChoice>()

  // Versions come newest first.
  for (const choice of choices)
    if (!seen.has(choice.datasetId)) seen.set(choice.datasetId, choice)

  return [...seen.values()]
}

export function schemasOf(
  choices: DatasetVersionChoice[],
): Array<{ id: string; name: string }> {
  const seen = new Map<string, string>()

  for (const choice of choices)
    if (choice.schemaId) seen.set(choice.schemaId, choice.schemaName)

  return [...seen]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

export function useDatasetVersionChoices(
  enabled: boolean,
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: ['ui-port', 'pipelines', 'dataset-version-choices'] as const,
    queryFn: async (): Promise<DatasetVersionChoice[]> => {
      const [versions, datasets, schemaVersions, schemaDefinitions] =
        await Promise.all([
          client.list<{
            id: string
            dataset_id: string
            schema_version_id?: string
            label: string
            created_at: string
          }>(
            'dataset_versions',
            '?select=id,dataset_id,schema_version_id,label,created_at&order=created_at.desc&limit=500',
          ),
          client.list<{ id: string; name: string; display_id: string | null }>(
            'datasets',
            '?select=id,name,display_id&order=name.asc',
          ),
          client.list<{ id: string; schema_id: string }>(
            'dataset_schema_versions',
            '?select=id,schema_id',
          ),
          client.list<{ id: string; name: string }>(
            'dataset_schema_definitions',
            '?select=id,name&order=name.asc',
          ),
        ])

      const byId = new Map(datasets.map((d) => [d.id, d]))

      const schemaOfVersion = new Map(
        schemaVersions.map((v) => [v.id, v.schema_id]),
      )

      const schemaNames = new Map(schemaDefinitions.map((d) => [d.id, d.name]))

      return versions
        .map((v) => {
          const dataset = byId.get(v.dataset_id)

          const name = dataset
            ? dataset.display_id
              ? `${dataset.display_id} · ${dataset.name}`
              : dataset.name
            : 'Dataset'

          const schemaId = schemaOfVersion.get(v.schema_version_id ?? '') ?? ''

          return {
            id: v.id,
            label: `${name} — ${v.label} (${formatDate(v.created_at)})`,
            datasetId: v.dataset_id,
            datasetName: dataset?.name ?? 'Dataset',
            schemaId,
            schemaName: schemaNames.get(schemaId) ?? '',
            sort: name,
          }
        })
        .sort((a, b) => a.sort.localeCompare(b.sort))
        .map(({ sort: _sort, ...choice }) => choice)
    },
    enabled,
    staleTime: 30_000,
  })
}

export interface PipelineOutputTargets {
  datasets: Array<{
    id: string
    name: string
    displayId: string | null

    schemaVersionId: string
  }>
  schemaVersions: Array<{ id: string; label: string }>
}

export async function fetchPipelineOutputTargets(
  client: DataClient,
): Promise<PipelineOutputTargets> {
  const [datasets, versions, definitions] = await Promise.all([
    client.list<{
      id: string
      name: string
      display_id: string | null
      schema_version_id: string
    }>(
      'datasets',
      '?select=id,name,display_id,schema_version_id&lifecycle=eq.active&order=name.asc',
    ),
    client.list<{ id: string; schema_id: string; version: number }>(
      'dataset_schema_versions',
      '?select=id,schema_id,version&lifecycle=eq.active&order=version.desc',
    ),
    client.list<{ id: string; name: string }>(
      'dataset_schema_definitions',
      '?select=id,name&order=name.asc',
    ),
  ])

  const nameById = new Map(definitions.map((d) => [d.id, d.name]))

  return {
    datasets: datasets.map((d) => ({
      id: d.id,
      name: d.name,
      displayId: d.display_id,
      schemaVersionId: d.schema_version_id,
    })),
    schemaVersions: versions
      .map((v) => ({
        id: v.id,
        label: `${nameById.get(v.schema_id) ?? 'Schema'} v${v.version}`,
      }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  }
}

export async function fetchPipelineDraftContext(
  client: DataClient,
): Promise<PipelineDraftContext> {
  const [targets, versions] = await Promise.all([
    fetchPipelineOutputTargets(client),
    client.list<{ id: string; schema_id: string; version: number }>(
      'dataset_schema_versions',
      '?select=id,schema_id,version&lifecycle=eq.active&order=version.desc',
    ),
  ])

  const newestPerSchema = new Map<string, { id: string; schema_id: string }>()

  for (const v of versions)
    if (!newestPerSchema.has(v.schema_id)) newestPerSchema.set(v.schema_id, v)

  const schemaNames = new Map(
    targets.schemaVersions.map((v) => [v.id, v.label.replace(/ v\d+$/, '')]),
  )

  const schemas = await Promise.all(
    [...newestPerSchema.values()].slice(0, 40).map(async (v) => ({
      definitionId: v.schema_id,
      versionId: v.id,
      name: schemaNames.get(v.id) ?? 'Schema',
      fields: (await fetchSchemaVersionFields(client, v.id)).map((f) => ({
        key: f.key,
        type: f.type,
      })),
    })),
  )

  return {
    schemas,
    datasets: targets.datasets.map((d) => ({
      id: d.id,
      name: d.name,
      schemaVersionId: d.schemaVersionId,
    })),
  }
}

export function usePipelineOutputTargets(
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: ['ui-port', 'pipelines', 'output-targets'] as const,
    queryFn: () => fetchPipelineOutputTargets(client),
    staleTime: 60_000,
  })
}

export interface SchemaFieldInfo {
  key: string
  label: string
  type: string
  required: boolean
}

export async function fetchSchemaVersionFields(
  client: DataClient,
  schemaVersionId: string,
): Promise<SchemaFieldInfo[]> {
  const rows = await client.list<{
    key: string
    label: string
    logical_type: string
    nullable: boolean
  }>(
    'dataset_schema_version_fields',
    `?select=key,label,logical_type,nullable&schema_version_id=eq.${encodeURIComponent(schemaVersionId)}&lifecycle=eq.active&order=display_order.asc`,
  )

  return rows.map((r) => ({
    key: r.key,
    label: r.label,
    type: r.logical_type,
    required: !r.nullable,
  }))
}

export function datasetVersionFieldsQuery(
  datasetVersionId: string,
  client: DataClient = notebookDataClient,
) {
  return queryOptions({
    queryKey: ['ui-port', 'pipelines', 'version-fields', datasetVersionId],
    queryFn: async (): Promise<SchemaFieldInfo[]> => {
      const versions = await client.list<{ schema_version_id: string }>(
        'dataset_versions',
        `?select=schema_version_id&id=eq.${encodeURIComponent(datasetVersionId)}`,
      )

      const schemaVersionId = versions[0]?.schema_version_id

      return schemaVersionId
        ? fetchSchemaVersionFields(client, schemaVersionId)
        : []
    },
    enabled: datasetVersionId.length > 0,
    staleTime: 60_000,
  })
}

export function useSchemaVersionFields(
  schemaVersionId: string,
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: ['ui-port', 'pipelines', 'schema-fields', schemaVersionId],
    queryFn: () => fetchSchemaVersionFields(client, schemaVersionId),
    enabled: schemaVersionId.length > 0,
    staleTime: 60_000,
  })
}

export function usePipelineDefinition(
  definitionId: string,
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: pipelineDataQueryKeys.definition(definitionId),

    queryFn: async () =>
      (await getPipelineDefinition(client, definitionId)) ?? null,
    staleTime: 15_000,
  })
}

export function usePipelineVersions(
  definitionId: string,
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: pipelineDataQueryKeys.versions(definitionId),
    queryFn: () => listPipelineDefinitionVersions(client, definitionId),
    staleTime: 15_000,
  })
}

export function useDefinitionRuns(
  versions: PipelineDefinitionVersionWire[],
  client: DataClient = notebookDataClient,
) {
  const versionIds = versions.map((v) => v.id)

  return useQuery({
    queryKey: [...pipelineDataQueryKeys.runs(versionIds.join(',')), versionIds],
    queryFn: async () => {
      const runs = await listByIds(versionIds, (ids) =>
        client.list<PipelineRunWire>(
          'pipeline_runs',
          `?select=id,workspace_id,definition_version_id,trigger_kind,status,attempt,retry_of_run_id,trigger_occurrence_id,schedule_id,input_digest,parameters,input_versions,result,error_code,error_message,started_at,finished_at,actor_user_id,actor_credential_id,created_at&definition_version_id=in.(${ids})&order=started_at.desc&limit=100`,
        ),
      )

      return runs
        .sort((a, b) => b.started_at.localeCompare(a.started_at))
        .slice(0, 100)
    },
    enabled: versionIds.length > 0,
    staleTime: 15_000,
  })
}

export function useRunNumbers(
  versions: PipelineDefinitionVersionWire[],
  client: DataClient = notebookDataClient,
) {
  const versionIds = versions.map((v) => v.id)

  return useQuery({
    queryKey: ['ui-port', 'pipelines', 'run-numbers', versionIds],
    queryFn: async () => {
      const runs = await listByIds(versionIds, (ids) =>
        client.list<{ id: string; started_at: string }>(
          'pipeline_runs',
          `?select=id,started_at&definition_version_id=in.(${ids})&order=started_at.asc&limit=5000`,
        ),
      )

      return runNumbers(runs)
    },
    enabled: versionIds.length > 0,
    staleTime: 15_000,
  })
}

const OPEN_RUN_POLL_MS = 2_000
const WAITING_RUN_POLL_MS = 15_000

/** How soon to look at a run again while it can still change by itself. */
export function runPollInterval(
  status: PipelineRunStatus | undefined,
): number | false {
  if (status === 'running') return OPEN_RUN_POLL_MS

  return status === 'waiting' ? WAITING_RUN_POLL_MS : false
}

export function usePipelineRun(
  runId: string,
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: pipelineDataQueryKeys.run(runId),
    queryFn: () =>
      client
        .list<PipelineRunWire>(
          'pipeline_runs',
          `?select=id,workspace_id,definition_version_id,trigger_kind,status,attempt,retry_of_run_id,trigger_occurrence_id,schedule_id,input_digest,parameters,input_versions,result,error_code,error_message,started_at,finished_at,actor_user_id,actor_credential_id,created_at&id=eq.${encodeURIComponent(runId)}`,
        )
        .then((rows) => rows[0]),
    // Live events can be held up or cut off, so an open run is also looked at.
    refetchInterval: (query) => runPollInterval(query.state.data?.status),
  })
}

export function usePipelineIdForRun(
  runId: string,
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: ['ui-port', 'pipelines', 'run-definition', runId],

    queryFn: async (): Promise<string | null> => {
      const run = await client.list<PipelineRunWire>(
        'pipeline_runs',
        `?select=id,definition_version_id&id=eq.${encodeURIComponent(runId)}`,
      )

      const versionId = run[0]?.definition_version_id

      if (!versionId) return null

      const versions = await client.list<{ definition_id: string }>(
        'pipeline_definition_versions',
        `?select=definition_id&id=eq.${encodeURIComponent(versionId)}`,
      )

      return versions[0]?.definition_id ?? null
    },
  })
}

export function useRunLogs(
  runId: string,
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: pipelineDataQueryKeys.runLogs(runId),
    queryFn: () => listPipelineRunLogs(client, runId),
  })
}

export function useRunOutputs(
  runId: string,
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: pipelineDataQueryKeys.runOutputs(runId),
    queryFn: () => listPipelineRunOutputs(client, runId),
  })
}

export function useRunForDatasetVersion(
  datasetVersionId: string | undefined,
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: ['ui-port', 'pipelines', 'run-for-version', datasetVersionId],
    queryFn: () => getRunForDatasetVersion(client, datasetVersionId ?? ''),
    enabled: Boolean(datasetVersionId),
  })
}

export function useRunReproductions(
  runId: string,
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: pipelineDataQueryKeys.reproductions(runId),
    queryFn: () => listPipelineReproductions(client, runId),
  })
}

export function useLatestReproductions(
  runIds: string[],
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: pipelineDataQueryKeys.latestReproductions(runIds),
    queryFn: () => listLatestReproductions(client, runIds),
    enabled: runIds.length > 0,
  })
}

export function useRunPrompts(
  runId: string,
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: pipelineDataQueryKeys.runPrompts(runId),
    queryFn: () => listPipelineRunPrompts(client, runId),
  })
}

export type PipelineRunDeliveryStatus =
  'pending' | 'delivered' | 'failed' | 'retrying' | 'dead_letter'

export interface PipelineRunDeliveryWire {
  id: string
  subscription_id: string
  event_type: string
  status: PipelineRunDeliveryStatus
  attempt: number
  response_status: number | null
  error_code: string | null
  error_message: string | null
  delivered_at: string | null
  created_at: string

  destination: { key: string; description: string | null } | null
}

export function readDeliveryIds(result: PipelineRunWire['result']): string[] {
  const raw = z.array(z.unknown()).safeParse(result.notificationDeliveryIds)

  if (!raw.success) return []

  return raw.data.flatMap((value) => {
    const id = z.string().min(1).safeParse(value)

    return id.success ? [id.data] : []
  })
}

export function useRunDeliveries(
  runId: string,
  deliveryIds: string[],
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: pipelineDataQueryKeys.runDeliveries(runId),
    queryFn: async (): Promise<PipelineRunDeliveryWire[]> => {
      const rows = (
        await listByIds(deliveryIds, (inList) =>
          client.list<Omit<PipelineRunDeliveryWire, 'destination'>>(
            'webhook_deliveries',
            `?select=id,subscription_id,event_type,status,attempt,response_status,error_code,error_message,delivered_at,created_at&id=in.(${inList})&order=created_at.asc`,
          ),
        )
      ).sort((a, b) => a.created_at.localeCompare(b.created_at))

      if (rows.length === 0) return []
      const subscriptionIds = [...new Set(rows.map((r) => r.subscription_id))]

      const subscriptions = await listByIds(subscriptionIds, (inList) =>
        client.list<{
          id: string
          key: string
          description: string | null
        }>(
          'webhook_subscriptions',
          `?select=id,key,description&id=in.(${inList})`,
        ),
      )

      const byId = new Map(subscriptions.map((s) => [s.id, s]))

      return rows.map((row) => ({
        ...row,
        destination: byId.get(row.subscription_id) ?? null,
      }))
    },
    enabled: deliveryIds.length > 0,
  })
}

export function useWorkspaceMemberNames(
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: ['ui-port', 'pipelines', 'member-names'] as const,
    queryFn: async (): Promise<Record<string, string>> => {
      const members = await client.rpc<WorkspaceMemberIdentity[]>(
        'workspace_members_list',
        {},
      )

      return Object.fromEntries(members.map((m) => [m.user_id, m.name]))
    },
    staleTime: 60_000,
  })
}

export interface PythonRuntimeInfo {
  available: boolean

  runtime?: string

  python?: string

  packages?: Record<string, string>

  message?: string
}

export function usePythonRuntime() {
  return useQuery({
    queryKey: ['ui-port', 'pipelines', 'python-runtime'] as const,
    queryFn: async (): Promise<PythonRuntimeInfo> => {
      const response = await fetch('/api/pipelines/runtime', {
        credentials: 'same-origin',
      })

      if (!response.ok)
        return { available: false, message: 'Python could not be checked.' }

      return z
        .object({
          available: z.boolean(),
          runtime: z.string().optional(),
          python: z.string().optional(),
          packages: z.record(z.string(), z.string()).optional(),
          message: z.string().optional(),
        })
        .parse(await response.json())
    },
    staleTime: 60_000,
    retry: false,
  })
}

export function useSchedules(
  definitionId: string,
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: pipelineDataQueryKeys.schedules(definitionId),
    queryFn: () => listPipelineSchedules(client, definitionId),
  })
}

export function useScheduleRuns(
  scheduleId: string,
  enabled: boolean,
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: pipelineDataQueryKeys.scheduleRuns(scheduleId),
    queryFn: () => listScheduleRuns(client, scheduleId),
    enabled,
  })
}

export function useScheduleActivity(
  scheduleId: string,
  enabled: boolean,
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: pipelineDataQueryKeys.scheduleActivity(scheduleId),
    queryFn: () => listScheduleActivity(client, scheduleId),
    enabled,
  })
}

export type {
  PipelineDefinitionVersionWire,
  PipelineRunLogWire,
  PipelineRunOutputWire,
  PipelineRunPromptWire,
  PipelineRunWire,
  PipelineScheduleWire,
}
