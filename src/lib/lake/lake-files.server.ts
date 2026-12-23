import { createHash } from 'node:crypto'

import { getPool } from '#/db/pool.server'
import { env } from '#/env.server'
import { getObjectStorage } from '../file-storage'
import { MissingStorageObjectError } from '../file-storage/types'
import type { ObjectStorage } from '../file-storage/types'

export interface LakeFileDeps {
  tokenWorkspace: (tokenSha256: string) => Promise<string | null>
  storage: ObjectStorage
}

export function realLakeFileDeps(): LakeFileDeps {
  return {
    tokenWorkspace: async (hash) => {
      const { rows } = await getPool(env.DATABASE_URL).query<{
        w: string | null
      }>(`SELECT internal.lake_token_workspace($1) AS w`, [hash])

      return rows[0]?.w ?? null
    },
    storage: getObjectStorage(),
  }
}

const SEGMENT = /^[a-z0-9][a-z0-9_.-]{0,100}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export function bearer(request: Request): string | null {
  const header = request.headers.get('authorization') ?? ''
  const bearerMatch = /^Bearer\s+(\S+)$/i.exec(header)

  if (bearerMatch) return bearerMatch[1]

  const basic = /^Basic\s+(\S+)$/i.exec(header)

  if (basic) {
    const decoded = Buffer.from(basic[1], 'base64').toString('utf8')
    const colon = decoded.indexOf(':')

    return colon >= 0 ? decoded.slice(colon + 1) : null
  }

  return null
}

const json = (status: number, message: string) =>
  new Response(JSON.stringify({ error: message }), {
    status,
    headers: { 'content-type': 'application/json' },
  })

async function readAll(
  stream: ReadableStream<Uint8Array>,
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = []
  const reader = stream.getReader()

  for (;;) {
    const { done, value } = await reader.read()

    if (done) break
    chunks.push(value)
  }

  return Buffer.concat(chunks)
}

function responseBody(bytes: Uint8Array): BodyInit {
  const body = new Uint8Array(bytes.byteLength)

  body.set(bytes)

  return body
}

export async function handleLakeFile(
  request: Request,
  workspaceId: string,
  splat: string,
  deps: LakeFileDeps,
): Promise<Response> {
  const token = bearer(request)

  if (!token) {
    return new Response(
      JSON.stringify({ error: 'A lake login is required.' }),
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
    return json(401, 'That lake login is not valid for this workspace.')
  }

  const parts = splat.split('/')

  // Parquet data files, and the Iceberg metadata that describes them.
  const data =
    parts.length === 3 &&
    parts[0] === 'main' &&
    parts.every((p) => SEGMENT.test(p)) &&
    parts[2].endsWith('.parquet')

  const metadata =
    parts.length === 4 &&
    parts[0] === 'iceberg' &&
    parts[2] === 'metadata' &&
    parts.every((p) => SEGMENT.test(p)) &&
    /\.(avro|json)$/.test(parts[3])

  if (!data && !metadata) {
    return json(404, 'No such file.')
  }

  const name = parts[parts.length - 1]

  const key = `lake/${workspaceId}/${splat}`
  let body: Uint8Array

  try {
    body = await readAll((await deps.storage.getStream(key)).stream)
  } catch (error) {
    if (error instanceof MissingStorageObjectError)
      return json(404, 'No such file.')
    throw error
  }

  const common = {
    'content-type': name.endsWith('.json')
      ? 'application/json'
      : 'application/octet-stream',
    'accept-ranges': 'bytes',
    'cache-control': 'private, max-age=3600',
    etag: `"${name}"`,
  }

  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') ?? '')

  if (range && (range[1] !== '' || range[2] !== '')) {
    const total = body.byteLength
    let start: number
    let end: number

    if (range[1] === '') {
      start = Math.max(0, total - Number(range[2]))
      end = total - 1
    } else {
      start = Number(range[1])
      end = range[2] === '' ? total - 1 : Math.min(Number(range[2]), total - 1)
    }

    if (start > end || start >= total) {
      return new Response(null, {
        status: 416,
        headers: { ...common, 'content-range': `bytes */${total}` },
      })
    }

    const slice = body.subarray(start, end + 1)

    return new Response(responseBody(slice), {
      status: 206,
      headers: {
        ...common,
        'content-length': String(slice.byteLength),
        'content-range': `bytes ${start}-${end}/${total}`,
      },
    })
  }

  if (request.method === 'HEAD') {
    return new Response(null, {
      status: 200,
      headers: { ...common, 'content-length': String(body.byteLength) },
    })
  }

  return new Response(responseBody(body), {
    status: 200,
    headers: { ...common, 'content-length': String(body.byteLength) },
  })
}
