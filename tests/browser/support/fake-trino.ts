import { createServer } from 'node:http'
import type { IncomingMessage, Server } from 'node:http'
import type { AddressInfo } from 'node:net'

/**
 * A stand-in for a Trino server in front of an Iceberg catalog. It speaks the real
 * client protocol (POST /v1/statement, then follow nextUri page by page) and holds
 * one table, lab.weights, laid out the way Sheetbase's own lake writes it: the unit
 * rides in the column comment.
 */
export interface FakeTrino {
  port: number
  statements: string[]
  close: () => Promise<void>
}

export interface FakeTrinoTable {
  columns: Array<{ name: string; type: string; comment: string }>
  rows: unknown[][]
}

const PAGE = 400

function body(request: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let text = ''
    request.on('data', (chunk: Buffer) => (text += chunk.toString()))
    request.on('end', () => resolve(text))
  })
}

export async function startFakeTrino(table: FakeTrinoTable): Promise<FakeTrino> {
  const statements: string[] = []
  let server: Server

  const handler = async (request: IncomingMessage, send: (b: unknown) => void) => {
    const url = new URL(request.url ?? '/', 'http://x')
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

    if (request.method === 'POST') {
      const sql = await body(request)
      statements.push(sql)

      if (/information_schema\.schemata/.test(sql)) {
        send({
          columns: [{ name: 'schema_name', type: 'varchar' }],
          data: [['information_schema'], ['lab']],
        })
      } else if (/information_schema\.tables/.test(sql)) {
        send({
          columns: [{ name: 'table_name', type: 'varchar' }, { name: 'table_type', type: 'varchar' }],
          data: [['weights', 'BASE TABLE']],
        })
      } else if (/SHOW COLUMNS/.test(sql)) {
        send({
          columns: ['Column', 'Type', 'Extra', 'Comment'].map((name) => ({ name, type: 'varchar' })),
          data: table.columns.map((c) => [c.name, c.type, '', c.comment]),
        })
      } else {
        const limit = Number(/LIMIT (\d+)/.exec(sql)?.[1] ?? table.rows.length)
        const total = Math.min(limit, table.rows.length)

        send({
          id: 'q1',
          columns: table.columns.map((c) => ({ name: c.name, type: c.type })),
          data: table.rows.slice(0, Math.min(PAGE, total)),
          ...(total > PAGE ? { nextUri: `${origin}/v1/statement/q1/1/${total}` } : {}),
        })
      }

      return
    }

    const next = /\/q1\/(\d+)\/(\d+)$/.exec(url.pathname)

    if (next) {
      const page = Number(next[1])
      const total = Number(next[2])
      const from = page * PAGE

      send({
        id: 'q1',
        data: table.rows.slice(from, Math.min(from + PAGE, total)),
        ...(from + PAGE < total ? { nextUri: `${origin}/v1/statement/q1/${page + 1}/${total}` } : {}),
      })
    }
  }

  server = createServer((request, response) => {
    const send = (payload: unknown) => {
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify(payload))
    }

    void handler(request, send).catch(() => {
      response.statusCode = 500
      response.end()
    })
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))

  return {
    port: (server.address() as AddressInfo).port,
    statements,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}
