// @vitest-environment node
import { createServer } from 'node:http'
import type { IncomingMessage, Server } from 'node:http'
import { z } from 'zod'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { createDataClient } from '#/lib/data-client'
import type { ConnectorAdapterContext } from './adapter'
import { trinoAdapter } from './trino.server'
import type { TrinoConnectorConfig } from './types'

const PAGE = 500
const TOTAL = 3000

interface Seen {
  statements: string[]
  headers: Array<IncomingMessage['headers']>
  cancelled: number
}

const seen: Seen = { statements: [], headers: [], cancelled: 0 }
let server: Server
let source: TrinoConnectorConfig
let mode: 'ok' | 'auth' | 'elsewhere' = 'ok'

const COLUMNS = [
  { name: 'sample', type: 'varchar' },
  { name: 'mass', type: 'double' },
]

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let text = ''
    request.on('data', (chunk: Buffer) => (text += chunk.toString()))
    request.on('end', () => resolve(text))
  })
}

beforeAll(async () => {
  server = createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url ?? '/', 'http://x')

      if (mode === 'auth') {
        response.statusCode = 401
        response.end('{}')

        return
      }

      const send = (body: TestReply) => {
        response.setHeader('content-type', 'application/json')
        response.end(JSON.stringify(body))
      }

      const origin = `http://127.0.0.1:${portOf(server)}`

      if (request.method === 'DELETE') {
        seen.cancelled += 1
        response.statusCode = 204
        response.end()

        return
      }

      if (request.method === 'POST' && url.pathname === '/v1/statement') {
        const sql = await readBody(request)
        seen.statements.push(sql)
        seen.headers.push(request.headers)

        if (/information_schema.schemata/.test(sql)) {
          send({
            columns: [{ name: 'schema_name', type: 'varchar' }],
            data: [['information_schema'], ['lab']],
          })
        } else if (/SHOW COLUMNS/.test(sql)) {
          send({
            columns: [
              { name: 'Column', type: 'varchar' },
              { name: 'Type', type: 'varchar' },
              { name: 'Extra', type: 'varchar' },
              { name: 'Comment', type: 'varchar' },
            ],
            data: [
              ['sample', 'varchar', '', 'Sample | id of the linked record'],
              ['mass', 'double', '', 'Mass | unit: mg (UCUM mg) | weighed'],
            ],
          })
        } else if (/FROM "iceberg"\."lab"\."weights"/.test(sql)) {
          const wanted = /LIMIT (\d+)/.exec(sql)
          const limit = wanted ? Number(wanted[1]) : TOTAL
          // Page 1 now, the rest by following nextUri.
          send({
            id: 'q1',
            nextUri:
              mode === 'elsewhere'
                ? 'http://example.org/v1/statement/q1/1'
                : `${origin}/v1/statement/q1/1/${limit}`,
            columns: COLUMNS,
            data: Array.from({ length: PAGE }, (_, i) => [
              `SMP-${i + 1}`,
              i + 0.5,
            ]),
          })
        } else {
          send({ columns: [], data: [] })
        }

        return
      }

      const next = /\/v1\/statement\/q1\/(\d+)\/(\d+)$/.exec(url.pathname)

      if (next) {
        const page = Number(next[1])
        const limit = Number(next[2])
        const from = page * PAGE
        const count = Math.min(PAGE, Math.min(limit, TOTAL) - from)

        const nextUri =
          from + count < Math.min(limit, TOTAL)
            ? `${origin}/v1/statement/q1/${page + 1}/${limit}`
            : undefined

        send({
          id: 'q1',
          nextUri,
          data: Array.from({ length: Math.max(count, 0) }, (_, i) => [
            `SMP-${from + i + 1}`,
            from + i + 0.5,
          ]),
        })

        return
      }

      response.statusCode = 404
      response.end()
    })()
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))

  source = {
    host: '127.0.0.1',
    port: portOf(server),
    catalog: 'iceberg',
    tls: false,
  }
})

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))

interface TestReply {
  id?: string
  nextUri?: string
  columns?: Array<{ name: string; type: string }>
  data?: Array<Array<string | number | null>>
  error?: { message: string }
  stats?: { state: string }
}

function portOf(listening: Server): number {
  return z.object({ port: z.number() }).parse(listening.address()).port
}

function context(
  limits = { previewRows: 100, importRows: 100_000 },
  secrets: Record<string, string> = { username: 'reader' },
): ConnectorAdapterContext {
  return {
    client: createDataClient(async () => {
      throw new Error('Unexpected application HTTP request.')
    }),
    workspaceId: 'ws',
    token: '',
    connector: {
      id: 'c',
      workspace_id: 'ws',
      key: 'trino',
      name: 'Trino',
      connector_type: 'database',
      direction: 'inbound',
      status: 'active',
      parser_id: null,
      config: {},
      created_at: '',
      updated_at: '',
    },
    limits: { ...limits, maxObjectBytes: 1024 },
    secrets,
    readFileObject: async () => null,
  }
}

describe('Trino source', () => {
  it('lists the schemas the catalog exposes, hiding information_schema', async () => {
    mode = 'ok'

    const found = await trinoAdapter.discover(context(), source, {})

    expect(found).toMatchObject({ schemas: ['lab'] })
  })

  it('reads every page of a table past 1,000 rows and carries the unit in the header', async () => {
    mode = 'ok'

    const read = await trinoAdapter.preview(
      context({ previewRows: 3000, importRows: 100_000 }),
      source,
      {
        schema: 'lab',
        table: 'weights',
      },
    )

    expect(read.columns).toEqual(['sample', 'mass (mg)'])
    expect(read.rows).toHaveLength(3000)
    expect(read.rows[0]).toEqual({ sample: 'SMP-1', 'mass (mg)': '0.5' })
    expect(read.rows[2999]?.sample).toBe('SMP-3000')
    expect(read.truncated).toBe(false)
  })

  it('says a preview is cut and cancels the query on the server', async () => {
    mode = 'ok'
    const before = seen.cancelled

    const read = await trinoAdapter.preview(
      context({ previewRows: 100, importRows: 100_000 }),
      source,
      {
        schema: 'lab',
        table: 'weights',
      },
    )

    expect(read.rows).toHaveLength(100)
    expect(read.truncated).toBe(true)
    expect(seen.cancelled).toBe(before + 1)
  })

  it('reads an Iceberg table as of a snapshot', async () => {
    mode = 'ok'

    await trinoAdapter.preview(context(), source, {
      schema: 'lab',
      table: 'weights',
      snapshotId: '8354',
    })

    expect(seen.statements.at(-1)).toContain('FOR VERSION AS OF 8354')
  })

  it.each(["lab'; DROP TABLE x", 'a b', '"lab"'])(
    'refuses an unsafe name before asking Trino: %s',
    async (schema) => {
      const count = seen.statements.length

      await expect(
        trinoAdapter.preview(context(), source, { schema, table: 'weights' }),
      ).rejects.toThrow(/plain letters/)
      expect(seen.statements).toHaveLength(count)
    },
  )

  it('refuses a follow-up link to another server', async () => {
    mode = 'elsewhere'

    await expect(
      trinoAdapter.preview(
        context({ previewRows: 700, importRows: 100_000 }),
        source,
        { schema: 'lab', table: 'weights' },
      ),
    ).rejects.toThrow(/different server/)
    mode = 'ok'
  })

  it('names a refused login in plain words', async () => {
    mode = 'auth'

    await expect(
      trinoAdapter.testConnection(context(), source),
    ).rejects.toMatchObject({ code: 'authentication_failed' })
    mode = 'ok'
  })

  it('never sends a password without TLS', async () => {
    mode = 'ok'

    await expect(
      trinoAdapter.testConnection(
        context(undefined, { username: 'reader', password: 'secret' }),
        source,
      ),
    ).rejects.toThrow(/only sent over TLS/)
  })

  it('sends the user and catalog headers', async () => {
    mode = 'ok'
    await trinoAdapter.testConnection(context(), source)

    expect(seen.headers.at(-1)?.['x-trino-user']).toBe('reader')
    expect(seen.headers.at(-1)?.['x-trino-catalog']).toBe('iceberg')
    // Real Trino cuts timestamps to milliseconds unless the client says it can take more.
    expect(seen.headers.at(-1)?.['x-trino-client-capabilities']).toBe(
      'PARAMETRIC_DATETIME',
    )
  })
})
