import { z } from 'zod'

import { createDataClient } from './data-client'
import type { DataClient } from './data-client'
import { rowIdentityKey } from './row-identity'
import { projectBoundColumns } from './sheet-bound-columns'
import {
  pipelineJsonObjectSchema,
  pipelineJsonValueSchema,
} from './pipelines/types'
import {
  parseSheetDefinitionConfiguration,
  sheetDefinitionUuidSchema as uuid,
} from './sheet-definition'
import type { SheetDefinitionConfiguration } from './sheet-definition'

const datasetSourceSchema = z.strictObject({
  sourceKind: z.literal('dataset'),
  bindingId: uuid,
  datasetId: uuid,
  datasetRevision: z.number().int().positive(),
  rowId: uuid.nullable(),
  revision: z.number().int().nullable(),
  matched: z.boolean(),
  values: pipelineJsonObjectSchema,
})

const recordSourceSchema = z.strictObject({
  sourceKind: z.literal('record'),
  bindingId: uuid,
  recordId: uuid,
  metadataVersion: z.number().int().positive(),
  fieldNames: z.custom<Record<string, string>>((value) => {
    const result = pipelineJsonObjectSchema.safeParse(value)

    return (
      result.success &&
      Object.values(result.data).every(
        (name) => z.string().safeParse(name).success,
      )
    )
  }),
  matched: z.literal(true),
  values: pipelineJsonObjectSchema,
})

const sourceSchema = z.discriminatedUnion('sourceKind', [
  datasetSourceSchema,
  recordSourceSchema,
])

export const composedSheetWireSchema = z.strictObject({
  instanceId: uuid,
  definitionVersionId: uuid.optional(),
  definitionConfiguration: z.unknown().optional(),
  revision: z.number().int().positive(),
  offset: z.number().int().min(0),
  limit: z.number().int().min(1).max(200),
  hasMore: z.boolean(),
  localFieldIds: z.array(uuid).max(256),
  identity: z.strictObject({
    kind: z.enum(['source', 'composite', 'local']),
    columnIds: z.array(uuid).min(1).max(8),
    logicalTypes: z
      .array(
        z.enum([
          'text',
          'integer',
          'decimal',
          'boolean',
          'date',
          'timestamp',
          'time',
          'duration',
          'well',
          'person',
          'category',
          'reference',
        ]),
      )
      .min(1)
      .max(8),
  }),
  rows: z.array(
    z.strictObject({
      identityValues: z.array(pipelineJsonValueSchema).min(1).max(8),
      sources: z.array(sourceSchema).min(1).max(17),
    }),
  ),
})

export type ComposedSheetRow = z.infer<
  typeof composedSheetWireSchema
>['rows'][number] & {
  rowKey: string
  compositionOffset?: number
}

export type ComposedSheetCellValue =
  ComposedSheetRow['sources'][number]['values'][string]

export interface ComposedSheetSnapshot extends Omit<
  z.infer<typeof composedSheetWireSchema>,
  'definitionConfiguration' | 'rows'
> {
  definitionConfiguration?: SheetDefinitionConfiguration
  rows: ComposedSheetRow[]
  boundProjection?: ReturnType<typeof projectBoundColumns>
}

export async function fetchComposedSheetRows(
  instanceId: string,
  options: { limit?: number; offset?: number } = {},
  client: DataClient = createDataClient(),
): Promise<ComposedSheetSnapshot> {
  const result = composedSheetWireSchema.parse(
    await client.rpc<unknown>('query_sheet_instance_rows', {
      p_instance_id: instanceId,
      p_limit: options.limit ?? 50,
      p_offset: options.offset ?? 0,
    }),
  )

  const rowKey = (
    row: z.infer<typeof composedSheetWireSchema>['rows'][number],
  ) => rowIdentityKey(result.identity, row.identityValues)

  const rows = result.rows.map((row) => ({
    ...row,
    rowKey: rowKey(row),
    compositionOffset: result.offset,
  }))

  const configuration = result.definitionConfiguration
    ? parseSheetDefinitionConfiguration(result.definitionConfiguration)
    : undefined

  const { definitionConfiguration: _, ...authoritative } = result

  const snapshot: ComposedSheetSnapshot = {
    ...authoritative,
    rows,
  }

  if (configuration) snapshot.definitionConfiguration = configuration

  if (result.definitionVersionId && configuration) {
    snapshot.boundProjection = projectBoundColumns({
      definitionVersionId: result.definitionVersionId,
      configuration,
      rows,
    })
  }

  return snapshot
}

export const COMPOSED_SHEET_PAGE_SIZE = 200

export interface ComposedSheetPagedSnapshot {
  snapshot: ComposedSheetSnapshot

  pinnedRevision: number

  restarted: boolean

  notice: string | null

  fetchedPages: number
}

export async function fetchComposedSheetPaged(
  instanceId: string,
  options: {
    pageCount?: number
    pageSize?: number
    previous?: ComposedSheetSnapshot | null
    previousPageCount?: number
    fetchPage?: (
      offset: number,
      limit: number,
    ) => Promise<ComposedSheetSnapshot>
    client?: DataClient
    maxRestarts?: number
  } = {},
): Promise<ComposedSheetPagedSnapshot> {
  const pageCount = Math.max(1, Math.floor(options.pageCount ?? 1))
  const pageSize = options.pageSize ?? COMPOSED_SHEET_PAGE_SIZE
  const maxRestarts = options.maxRestarts ?? 1
  const client = options.client ?? createDataClient()

  const fetchPage =
    options.fetchPage ??
    ((offset: number, limit: number) =>
      fetchComposedSheetRows(instanceId, { offset, limit }, client))

  let fetchedPages = 0

  const pull = async (page: number): Promise<ComposedSheetSnapshot> => {
    fetchedPages += 1

    return fetchPage(page * pageSize, pageSize)
  }

  if (options.previous && (options.previousPageCount ?? 0) >= pageCount) {
    return {
      snapshot: options.previous,
      pinnedRevision: options.previous.revision,
      restarted: false,
      notice: null,
      fetchedPages,
    }
  }

  if (
    options.previous &&
    (options.previousPageCount ?? 0) > 0 &&
    !options.previous.hasMore
  ) {
    return {
      snapshot: options.previous,
      pinnedRevision: options.previous.revision,
      restarted: false,
      notice: null,
      fetchedPages,
    }
  }

  const revisionMoved = new Error('Sheet composition revision moved.')

  const collect = async (
    wanted: number,
  ): Promise<{ pages: ComposedSheetSnapshot[]; pin: number }> => {
    const pages: ComposedSheetSnapshot[] = []

    for (let page = 0; page < wanted; page += 1) {
      const next = await pull(page)
      const pin = pages.at(0)?.revision

      if (pin !== undefined && next.revision !== pin) {
        throw revisionMoved
      }

      pages.push(next)

      if (!next.hasMore) break
    }

    const first = pages.at(0)

    if (!first) throw new Error('no pages')

    return { pages, pin: first.revision }
  }

  let restarts = 0
  const cachedCount = Math.max(0, Math.floor(options.previousPageCount ?? 0))

  if (options.previous && cachedCount > 0) {
    const pin = options.previous.revision
    const pages: ComposedSheetSnapshot[] = []

    try {
      for (let page = cachedCount; page < pageCount; page += 1) {
        const next = await pull(page)

        if (next.revision !== pin) throw revisionMoved
        pages.push(next)

        if (!next.hasMore) break
      }

      const merged = mergeComposedSheetSnapshots([options.previous, ...pages])

      if (!merged) {
        throw new Error(
          'This Sheet could not be composed from its Dataset or Record bindings.',
        )
      }

      return {
        snapshot: merged,
        pinnedRevision: pin,
        restarted: false,
        notice: null,
        fetchedPages,
      }
    } catch (error) {
      if (error !== revisionMoved || maxRestarts < 1) {
        throw error
      }

      restarts += 1
    }
  }

  for (;;) {
    try {
      const { pages: done, pin } = await collect(pageCount)
      const merged = mergeComposedSheetSnapshots(done)

      if (!merged) {
        throw new Error(
          'This Sheet could not be composed from its Dataset or Record bindings.',
        )
      }

      return {
        snapshot: merged,
        pinnedRevision: pin,
        restarted: restarts > 0,
        notice:
          restarts > 0
            ? 'The Sheet changed while loading more rows — restarted from the first rows against the latest revision.'
            : null,
        fetchedPages,
      }
    } catch (error) {
      if (error !== revisionMoved) throw error

      if (restarts < maxRestarts) {
        restarts += 1
        continue
      }

      const fresh = await pull(0)
      const merged = mergeComposedSheetSnapshots([fresh])

      if (!merged) {
        throw new Error(
          'This Sheet could not be composed from its Dataset or Record bindings.',
        )
      }

      return {
        snapshot: merged,
        pinnedRevision: fresh.revision,
        restarted: true,
        notice:
          'The Sheet changed while loading more rows — restarted from the first rows against the latest revision.',
        fetchedPages,
      }
    }
  }
}

export function mergeComposedSheetSnapshots(
  pages: ComposedSheetSnapshot[],
): ComposedSheetSnapshot | null {
  const first = pages.at(0)

  if (!first) return null
  const last = pages.at(-1)

  const merged: ComposedSheetSnapshot = {
    ...first,
    offset: first.offset,
    hasMore: last?.hasMore ?? false,
    rows: pages.flatMap((page) => page.rows),
  }

  if (first.boundProjection) {
    merged.boundProjection = {
      columns: first.boundProjection.columns,
      rows: pages.flatMap((page) => page.boundProjection?.rows ?? []),
    }
  }

  return merged
}
