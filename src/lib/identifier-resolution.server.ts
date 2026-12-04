import type { Pool } from 'pg'

import { getScopedClient } from '#/lib/admin-platform'
import { isUuid } from '#/lib/identifier-resolution'
import type { IdentifierEntity } from '#/lib/identifier-resolution'

interface EntitySpec {
  table: string
  column: string

  kind?: string

  revisionOfRecord?: boolean
}

const ENTITY_SPECS: Record<IdentifierEntity, EntitySpec> = {
  project: { table: 'api.projects', column: 'display_id' },
  dataset: { table: 'api.datasets', column: 'display_id' },
  instrument: { table: 'api.instruments', column: 'display_id' },
  sheet: { table: 'api.sheet_instances', column: 'display_id' },
  pipeline: { table: 'api.pipeline_definitions', column: 'display_id' },

  analysis: {
    table: `(SELECT id, workspace_id, display_id, created_at
               FROM api.analysis_views
             UNION ALL
             SELECT id, workspace_id, display_id, created_at
               FROM api.analysis_definitions) AS analyses`,
    column: 'display_id',
  },
  record: { table: 'api.records', column: 'identifier' },
  experiment: {
    table: 'api.records',
    column: 'identifier',
    kind: 'experiment',
  },
  sample: { table: 'api.records', column: 'identifier', kind: 'sample' },
  review: {
    table: 'api.records',
    column: 'identifier',
    revisionOfRecord: true,
  },
}

export interface ResolveIdentifierRequest {
  entity: IdentifierEntity
  identifier: string
  workspaceId: string
  userId: string

  pool?: Pool
}

export async function resolveIdentifier(
  input: ResolveIdentifierRequest,
): Promise<string | null> {
  const spec = ENTITY_SPECS[input.entity]

  const { client, release } = await getScopedClient(
    input.workspaceId,
    input.userId,
    input.pool,
  )

  try {
    if (spec.revisionOfRecord) {
      const { rows } = await client.query<{ id: string }>(
        `SELECT r.id AS id
           FROM api.revisions r
           JOIN api.records rec ON rec.id = r.record_id
          WHERE rec.workspace_id = $1 AND rec.identifier = $2
          ORDER BY r.created_at DESC, r.id DESC
          LIMIT 1`,
        [input.workspaceId, input.identifier],
      )

      return rows[0]?.id ?? null
    }

    const params: string[] = [input.workspaceId, input.identifier]
    let where = `workspace_id = $1 AND ${spec.column} = $2`

    if (spec.kind) {
      params.push(spec.kind)
      where += ` AND kind = $3`
    }

    const { rows } = await client.query<{ id: string }>(
      `SELECT id FROM ${spec.table}
        WHERE ${where}
        ORDER BY created_at ASC, id ASC
        LIMIT 1`,
      params,
    )

    return rows[0]?.id ?? null
  } finally {
    await release()
  }
}

export async function resolveRecordKind(input: {
  ref: string
  workspaceId: string
  userId: string
  pool?: Pool
}): Promise<string | null> {
  const { client, release } = await getScopedClient(
    input.workspaceId,
    input.userId,
    input.pool,
  )

  try {
    const byId = isUuid(input.ref)

    const { rows } = await client.query<{ kind: string }>(
      `SELECT kind FROM api.records
        WHERE workspace_id = $1 AND ${byId ? 'id = $2::uuid' : 'identifier = $2'}
        ORDER BY created_at ASC, id ASC
        LIMIT 1`,
      [input.workspaceId, input.ref],
    )

    return rows[0]?.kind ?? null
  } finally {
    await release()
  }
}
