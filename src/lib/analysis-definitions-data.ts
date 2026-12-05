import { toJson } from '#/lib/json'
import { z } from 'zod'

import { createDataClient } from './data-client'
import type { DataClient } from './data-client'
import type { SourceRevision } from './analysis-studio-data'
import type { AnalysisDefinition } from './analysis-definition'
import type { CanonicalDatasetSource } from './chart-data'

export { detectStaleSources } from './analysis-studio-data'

export const analysisDefinitionsDataClient = createDataClient()

export const analysisDefinitionQueryKeys = {
  all: ['analysis-definitions'] as const,
  list: () => ['analysis-definitions', 'list'] as const,
  detail: (id: string) => ['analysis-definitions', 'detail', id] as const,
}

export interface AnalysisDefinitionWire {
  id: string
  workspace_id: string
  owner_user_id: string
  name: string
  display_id?: string | null
  version: number
  definition: unknown
  source_revisions: SourceRevision[]
  created_at: string
  updated_at: string
}

export function captureDefinitionSourceRevisions(
  sources: CanonicalDatasetSource[],
  definition: AnalysisDefinition,
): SourceRevision[] {
  const byId = new Map(sources.map((s) => [s.datasetId, s]))

  return definition.datasets.map((ref) => {
    const source = byId.get(ref.datasetId)

    return {
      datasetId: ref.datasetId,
      schemaVersionNumber: source?.schemaVersionNumber ?? 0,
      revision: source?.revision ?? 0,
    }
  })
}

export async function fetchAnalysisDefinitions(
  client: DataClient = analysisDefinitionsDataClient,
): Promise<AnalysisDefinitionWire[]> {
  return client.list<AnalysisDefinitionWire>(
    'analysis_definitions',
    '?select=*&order=name.asc',
  )
}

export async function fetchAnalysisDefinition(
  client: DataClient,
  id: string,
): Promise<AnalysisDefinitionWire | null> {
  const rows = await client.list<AnalysisDefinitionWire>(
    'analysis_definitions',
    `?id=eq.${encodeURIComponent(id)}&select=*&limit=1`,
  )

  return rows[0] ?? null
}

function wireJson<Value>(value: Value): z.core.util.JSONType {
  return toJson(value)
}

export interface SaveAnalysisDefinitionInput {
  id?: string
  name: string
  definition: AnalysisDefinition
  source_revisions: SourceRevision[]
}

export async function createAnalysisDefinition(
  client: DataClient,
  input: SaveAnalysisDefinitionInput,
  workspaceId: string,
  userId: string,
): Promise<AnalysisDefinitionWire> {
  const created = await client.insert<AnalysisDefinitionWire[]>(
    'analysis_definitions',
    {
      workspace_id: workspaceId,
      owner_user_id: userId,
      name: input.name,
      definition: wireJson(input.definition),
      source_revisions: wireJson(input.source_revisions),
    },
  )

  return created[0]
}

export async function updateAnalysisDefinition(
  client: DataClient,
  id: string,
  input: SaveAnalysisDefinitionInput,
): Promise<AnalysisDefinitionWire> {
  const updated = await client.patch<AnalysisDefinitionWire>(
    'analysis_definitions',
    `?id=eq.${encodeURIComponent(id)}`,
    {
      name: input.name,
      definition: wireJson(input.definition),
      source_revisions: wireJson(input.source_revisions),
    },
  )

  return updated[0]
}

export async function saveAnalysisDefinition(
  client: DataClient,
  input: SaveAnalysisDefinitionInput,
  workspaceId: string,
  userId: string,
): Promise<AnalysisDefinitionWire> {
  if (input.id) {
    return updateAnalysisDefinition(client, input.id, input)
  }

  return createAnalysisDefinition(client, input, workspaceId, userId)
}

export async function deleteAnalysisDefinition(
  client: DataClient,
  id: string,
): Promise<void> {
  await client.remove(
    'analysis_definitions',
    `?id=eq.${encodeURIComponent(id)}`,
  )
}

export interface FreezeAnalysisBlockArgs {
  blockId: string
  expectedVersion: number
}

export async function freezeAnalysisBlock(
  client: DataClient,
  args: FreezeAnalysisBlockArgs,
): Promise<void> {
  await client.rpc('freeze_analysis_block', {
    p_block_id: args.blockId,
    p_expected_version: args.expectedVersion,
  })
}

export async function unfreezeAnalysisBlock(
  client: DataClient,
  args: FreezeAnalysisBlockArgs,
): Promise<void> {
  await client.rpc('unfreeze_analysis_block', {
    p_block_id: args.blockId,
    p_expected_version: args.expectedVersion,
  })
}

export function definitionNameFrom(base: string, attempt = 1): string {
  const suffix = attempt > 1 ? ` ${attempt}` : ''

  const cleaned = base
    .replace(/[^\p{L}\p{N} _.-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')

  const head = (cleaned || 'Analysis').slice(0, 99 - suffix.length)

  return `${head.replace(/[^\p{L}\p{N}]+$/u, '') || 'Analysis'}${suffix}`
}

const thrownErrorSchema = z.looseObject({ code: z.string().optional() })

export async function composeAnalysisDefinition(
  client: DataClient,
  input: {
    chartViewId: string
    statisticDefinitionId?: string | null
    name: string
  },
): Promise<AnalysisDefinitionWire> {
  let lastError: unknown

  for (let attempt = 1; attempt <= 5; attempt += 1) {
    try {
      return await client.rpc<AnalysisDefinitionWire>(
        'compose_analysis_definition',
        {
          p_chart_view_id: input.chartViewId,
          p_statistic_definition_id: input.statisticDefinitionId ?? null,
          p_name: definitionNameFrom(input.name, attempt),
        },
      )
    } catch (error) {
      lastError = error
      const coded = thrownErrorSchema.safeParse(error)

      if (!coded.success || coded.data.code !== '23505') throw error
    }
  }

  throw lastError
}
