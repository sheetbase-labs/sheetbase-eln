import { createHash } from 'node:crypto'
import { z } from 'zod'

import { getPool } from '#/db/pool.server'
import { env } from '#/env.server'
import { bearer, realLakeFileDeps } from './lake-files.server'
import type { LakeFileDeps } from './lake-files.server'
import { MissingStorageObjectError } from '../file-storage/types'
import { filesBase, icebergKey } from './lake-iceberg.server'

// A read-only Iceberg REST catalogue over the workspace's open tables. It lists
// the tables and hands out each one's metadata; the files themselves come from
// the same file route as the DuckLake files. Nothing here writes.
export interface IcebergTableRow {
  table_name: string
  dir: string
  metadata: string
  aliases: string[]
}

export interface IcebergCatalogueDeps extends LakeFileDeps {
  tables: (workspaceId: string) => Promise<IcebergTableRow[]>
  baseUrl: string
}

export function realIcebergDeps(): IcebergCatalogueDeps {
  return {
    ...realLakeFileDeps(),
    baseUrl: env.BETTER_AUTH_URL,
    tables: async (workspaceId) =>
      (
        await getPool(env.DATABASE_URL).query<IcebergTableRow>(
          `SELECT table_name, dir, metadata, aliases FROM internal.lake_iceberg_tables($1)`,
          [workspaceId],
        )
      ).rows,
  }
}

const NAMESPACE = 'main'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

type Json = string | number | boolean | null | Json[] | { [key: string]: Json }

const reply = (status: number, body: Json, head = false) =>
  new Response(head ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })

const failure = (status: number, type: string, message: string) =>
  reply(status, { error: { message, type, code: status } })

const ENDPOINTS = [
  'GET /v1/{prefix}/namespaces',
  'GET /v1/{prefix}/namespaces/{namespace}',
  'HEAD /v1/{prefix}/namespaces/{namespace}',
  'GET /v1/{prefix}/namespaces/{namespace}/tables',
  'GET /v1/{prefix}/namespaces/{namespace}/tables/{table}',
  'HEAD /v1/{prefix}/namespaces/{namespace}/tables/{table}',
]

export async function handleIcebergCatalogue(
  request: Request,
  workspaceId: string,
  splat: string,
  deps: IcebergCatalogueDeps,
): Promise<Response> {
  const token = bearer(request)

  if (!token) {
    return new Response(
      JSON.stringify({
        error: {
          message: 'A lake login is required.',
          type: 'NotAuthorizedException',
          code: 401,
        },
      }),
      {
        status: 401,
        headers: {
          'content-type': 'application/json',
          'www-authenticate': 'Bearer realm="sheetbase-lake"',
        },
      },
    )
  }

  const owner = await deps.tokenWorkspace(
    createHash('sha256').update(token).digest('hex'),
  )

  if (!owner || owner !== workspaceId || !UUID.test(workspaceId)) {
    return failure(
      401,
      'NotAuthorizedException',
      'That lake login is not valid for this workspace.',
    )
  }

  const head = request.method === 'HEAD'

  if (request.method !== 'GET' && !head) {
    return failure(
      405,
      'UnsupportedOperationException',
      'This catalogue is read-only. Change data in Sheetbase.',
    )
  }

  const path = splat.replace(/^\/+|\/+$/g, '').split('/')

  if (path[0] !== 'v1')
    return failure(404, 'NoSuchRouteException', 'Not found.')

  // The catalogue has no prefix: /v1/namespaces, never /v1/<prefix>/namespaces.
  const rest = path.slice(1)

  if (rest.length === 1 && rest[0] === 'config') {
    return reply(
      200,
      {
        defaults: {},
        overrides: {},
        endpoints: ENDPOINTS,
      },
      head,
    )
  }

  if (rest[0] !== 'namespaces') {
    return failure(404, 'NoSuchRouteException', 'Not found.')
  }

  if (rest.length === 1) {
    return reply(200, { namespaces: [[NAMESPACE]] }, head)
  }

  if (rest[1] !== NAMESPACE) {
    return failure(
      404,
      'NoSuchNamespaceException',
      `There is no namespace ${rest[1]}. The tables are in ${NAMESPACE}.`,
    )
  }

  if (rest.length === 2) {
    return reply(200, { namespace: [NAMESPACE], properties: {} }, head)
  }

  if (rest[2] !== 'tables') {
    return failure(404, 'NoSuchRouteException', 'Not found.')
  }

  const tables = await deps.tables(workspaceId)

  if (rest.length === 3) {
    return reply(
      200,
      {
        identifiers: tables.map((t) => ({
          namespace: [NAMESPACE],
          name: t.table_name,
        })),
      },
      head,
    )
  }

  const name = decodeURIComponent(rest[3])

  const table = tables.find(
    (t) => t.table_name === name || t.aliases.includes(name),
  )

  if (!table) {
    return failure(404, 'NoSuchTableException', `There is no table ${name}.`)
  }

  if (head) return reply(200, null, true)

  let metadata: Json

  try {
    const { stream } = await deps.storage.getStream(
      icebergKey(workspaceId, table.dir, table.metadata),
    )

    metadata = z.json().parse(JSON.parse(await new Response(stream).text()))
  } catch (error) {
    if (error instanceof MissingStorageObjectError) {
      return failure(
        404,
        'NoSuchTableException',
        `The Iceberg files of ${name} are not written yet.`,
      )
    }

    throw error
  }

  return reply(200, {
    'metadata-location': `${filesBase(deps.baseUrl, workspaceId)}/iceberg/${table.dir}/metadata/${table.metadata}`,
    metadata,
    config: {},
  })
}
