import { mergeChunkedRows, splitLongInQuery } from '#/lib/chunked-in-query'
import { z } from 'zod'

import type { JsonObject, JsonValue } from './workspace-admin'
import { markSessionExpired } from './session-expiry'
import { waitOutRateLimit } from './rate-limit-wait'
import { CLIENT_ID_HEADER, getOrCreateClientId } from './client-identity'
import { isBatchableRead } from './batchable-reads'
import { devFetch } from './dev-network'
import { queueRead } from './read-batch'
import { announcePluginWarnings } from './plugin-warnings'
import {
  CHANGE_REASON_REQUIRED_CODE,
  askForChangeReason,
  rememberedChangeReason,
} from './change-reason'
import { REFUSAL_HEADER } from './errors'

export interface DataError {
  code: string
  message: string
}

const proxyErrorSchema = z.object({
  error: z.object({
    category: z.unknown().optional(),
    code: z.unknown().optional(),
    message: z.string(),
  }),
})

const postgrestErrorSchema = z.object({
  code: z.string().nullish(),
  message: z.string().nullable(),
})

const API_BASE = '/api/db'

export const CHANGE_REASON_HEADER = 'x-sheetbase-change-reason'

export class DataClientError extends Error {
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.name = 'DataClientError'
    this.code = code
    this.status = status
  }
}

async function parseError(response: Response): Promise<DataClientError> {
  let body: unknown

  try {
    body = await response.json()
  } catch {
    // Preserve fallback even when a supplied fetch implementation throws synchronously.
  }

  const envelope = proxyErrorSchema.safeParse(body)

  if (envelope.success) {
    const code = z
      .string()
      .safeParse(envelope.data.error.category ?? envelope.data.error.code)

    if (code.success && code.data && envelope.data.error.message) {
      return new DataClientError(
        response.headers.get(REFUSAL_HEADER) ?? code.data,
        envelope.data.error.message,
        response.status,
      )
    }
  }

  const pgrst = postgrestErrorSchema.safeParse(body)

  if (pgrst.success) {
    return new DataClientError(
      pgrst.data.code ?? 'upstream_error',
      pgrst.data.message ?? response.statusText,
      response.status,
    )
  }

  return new DataClientError(
    'unknown_error',
    response.statusText || 'Request failed',
    response.status,
  )
}

export interface DataClient {
  prime?: (read: ReadSpec) => void

  primeWith?: (
    read: ReadSpec,
    answer: Promise<ReadAnswer>,
    since: number,
  ) => void
  list: <T>(resource: string, query?: string) => Promise<T[]>

  count: (resource: string, query?: string) => Promise<number>
  rpc: <T>(
    name: string,

    args: JsonObject,
    options?: { changeReason?: string },
  ) => Promise<T>

  insert: <T>(resource: string, row: JsonObject) => Promise<T>
  patch: <T>(
    resource: string,
    query: string,

    row: JsonObject,
  ) => Promise<T[]>

  remove: (resource: string, query: string) => Promise<JsonValue[]>
}

const SHARED_READ_MS = 1000

const PRIMED_READ_MS = 10_000

export interface ReadAnswer {
  body: string
  status: number
  contentRange: string | null
}

interface SharedRead {
  at: number
  created: number
  settled: boolean

  primed: boolean
  result: Promise<ReadAnswer>
}

export interface ReadSpec {
  method: 'GET' | 'POST'
  path: string
  headers: Record<string, string>
  body?: string
}

let readObserver: ((read: ReadSpec) => void) | null = null

export function observeReads(listener: ((read: ReadSpec) => void) | null) {
  readObserver = listener
}

export function primeRead(read: ReadSpec): void {
  createDataClient().prime?.(read)
}

export function primeReadWith(
  read: ReadSpec,
  answer: Promise<ReadAnswer>,
  since: number,
): void {
  createDataClient().primeWith?.(read, answer, since)
}

const readStores = new Set<Map<string, SharedRead>>()
const sharedReads = new WeakMap<typeof fetch, Map<string, SharedRead>>()

export function dropSharedReads(): void {
  readStores.forEach((store) => store.clear())
}

type RowsChangedListener = (path: string) => void

const rowsChangedListeners = new Set<RowsChangedListener>()

export function onRowsChanged(listener: RowsChangedListener): () => void {
  rowsChangedListeners.add(listener)

  return () => {
    rowsChangedListeners.delete(listener)
  }
}

function readStoreFor(fetchImpl: typeof fetch): Map<string, SharedRead> | null {
  if (typeof window === 'undefined') return null
  let store = sharedReads.get(fetchImpl)

  if (!store) {
    store = new Map()
    sharedReads.set(fetchImpl, store)
    readStores.add(store)
  }

  return store
}

const READ_ONLY_RPC =
  /^\/rpc\/(set_list_view$|my_|is_|can_|has_|get_|list_|query_|compare_|record_recent_view$|require_capability$|project_members$|workspace_(members_list|member_status|groups_list|project_access_rules)$|[a-z_]*_list$)/

function changesRows(path: string, method: string | undefined): boolean {
  if (method === undefined || method === 'GET') return false

  if (isBatchableRead(method, path)) return false

  return !READ_ONLY_RPC.test(path)
}

const WRITING_RPC =
  /^\/rpc\/(create|set|update|remove|delete|save|apply|retire|request|cancel|add|archive|unarchive|resolve|move|start|restore|publish|complete|revoke|edit|register|link|unlink|submit|assign|unassign|mark|withdraw|commit|duplicate|fail|receive|instantiate|insert|decide|approve|reject|clear|freeze|unfreeze|follow|unfollow|return|promote|bind|rotate|replace|upgrade|reparent|transition|mutate|enable|disable|leave|rename|reorder|sign|install|append|advance|change|release|end|grant|accept|share|unshare|dispose|discard|quarantine|dismiss|undo|pin|unpin|reopen|transfer|certify|import|suspend|reinstate|reissue|dissolve|resume|activate|aliquot|pool|join|flag|skip|keep|claim|confirm|acknowledge|send|reply|answer|post|log|finalize|ensure|configure|extension|enrol|propose|adopt|convert|retarget|consume|ingest|touch|run|recompute|sweep|prune|snapshot|record_(?:sample_measurement|reagent_movement|stocktake_scan|qc_check|instrument_calibration|protocol_deviation_reason|client_sharing))/

function announcesChange(path: string, method: string | undefined): boolean {
  if (!changesRows(path, method)) return false

  return !path.startsWith('/rpc/') || WRITING_RPC.test(path)
}

function batchedHeaders(headers: Headers) {
  return Object.fromEntries(
    ['accept', 'prefer', 'range', 'content-type'].flatMap((name) => {
      const value = headers.get(name)

      return value ? [[name, value]] : []
    }),
  )
}

export function createDataClient(fetchImpl: typeof fetch = fetch): DataClient {
  const reads = readStoreFor(fetchImpl)

  function readKey(spec: ReadSpec): string {
    return `${spec.method} ${spec.path}\n${spec.headers.prefer}\n${spec.headers.range}\n${spec.body ?? ''}`
  }

  async function sharedRead(
    spec: ReadSpec,
    primed = false,
  ): Promise<ReadAnswer> {
    const run = async () => {
      const response = await request(spec.path, {
        method: spec.method,
        headers: spec.headers,
        body: spec.body,
      })

      return {
        body: await response.text(),
        status: response.status,
        contentRange: response.headers.get('content-range'),
      }
    }

    if (!reads) return run()

    if (!primed) readObserver?.(spec)
    const key = readKey(spec)
    const known = reads.get(key)

    if (known?.primed) {
      if (primed) return known.result

      if (Date.now() - known.created > PRIMED_READ_MS) {
        reads.delete(key)
      } else {
        known.primed = false
        known.at = Date.now()

        return known.result.catch(() => sharedRead(spec))
      }
    } else if (
      known &&
      (!known.settled || Date.now() - known.at < SHARED_READ_MS)
    ) {
      return known.result
    }

    const entry: SharedRead = {
      at: Date.now(),
      created: Date.now(),
      settled: false,
      primed,
      result: run(),
    }

    reads.set(key, entry)

    const settle = () => {
      entry.settled = true

      if (!entry.primed) entry.at = Date.now()
    }

    entry.result.then(settle, () => {
      settle()

      if (reads.get(key) === entry) reads.delete(key)
    })

    return entry.result
  }

  function sharedGet(path: string, headers: Record<string, string>) {
    return sharedRead({ method: 'GET', path, headers })
  }

  async function request(path: string, init: RequestInit): Promise<Response> {
    const headers = new Headers(init.headers)

    const clientId = getOrCreateClientId()

    if (clientId) headers.set(CLIENT_ID_HEADER, clientId)

    const writes = init.method !== undefined && init.method !== 'GET'
    const changes = changesRows(path, init.method)

    if (changes) dropSharedReads()

    if (writes && !headers.has(CHANGE_REASON_HEADER)) {
      const known = rememberedChangeReason()

      if (known) headers.set(CHANGE_REASON_HEADER, known)
    }

    const sendAlone = () =>
      devFetch(fetchImpl, `${API_BASE}${path}`, { ...init, headers })

    const bodyText = z.string().safeParse(init.body)

    const queued = queueRead(
      {
        path,
        method: init.method === 'POST' ? 'POST' : 'GET',
        headers: batchedHeaders(headers),

        body: bodyText.success ? bodyText.data : undefined,
      },
      sendAlone,
      (url, batchInit) => devFetch(fetchImpl, url, batchInit),
      (batchHeaders) => {
        if (clientId) batchHeaders.set(CLIENT_ID_HEADER, clientId)
      },
    )

    let response = await (queued ?? sendAlone())

    if (response.status === 429 && !changesRows(path, init.method)) {
      await waitOutRateLimit(response.headers.get('retry-after'))
      response = await sendAlone()
    }

    if (!response.ok && writes && !headers.has(CHANGE_REASON_HEADER)) {
      const refusal = await parseError(response.clone())

      if (refusal.code === CHANGE_REASON_REQUIRED_CODE) {
        const reason = await askForChangeReason()

        if (reason) {
          headers.set(CHANGE_REASON_HEADER, reason)
          response = await devFetch(fetchImpl, `${API_BASE}${path}`, {
            ...init,
            headers,
          })
        }
      }
    }

    if (changes) dropSharedReads()

    if (!response.ok) {
      if (response.status === 401 && typeof window !== 'undefined') {
        console.warn(`Data request returned 401: ${path}`)
        markSessionExpired()
      }

      throw await parseError(response)
    }

    if (writes) announcePluginWarnings(response)

    if (announcesChange(path, init.method))
      rowsChangedListeners.forEach((listener) => listener(path))

    return response
  }

  async function listRows<T>(resource: string, query = ''): Promise<T[]> {
    const groups = splitLongInQuery(query)

    if (groups) {
      const parts = await Promise.all(
        groups.map((group) => listRows<T>(resource, group)),
      )

      return mergeChunkedRows(query, parts)
    }

    const shared = await sharedGet(`/${resource}${query}`, {
      accept: 'application/json',
    })

    const parsed: unknown = JSON.parse(shared.body)

    // A list that comes back as anything but an array (an error body, a gateway
    // page) must fail the query, not reach a component that maps over it.
    if (!Array.isArray(parsed))
      throw new Error(`The ${resource} list did not come back as a list.`)

    // SAFETY: the list endpoint returns a JSON array of the caller's row type.
    return parsed as T[]
  }

  return {
    prime(read: ReadSpec) {
      if (!reads) return

      sharedRead(read, true).catch(() => undefined)
    },

    primeWith(read: ReadSpec, answer: Promise<ReadAnswer>, since: number) {
      if (!reads) return
      const key = readKey(read)

      if (reads.has(key)) return

      const entry: SharedRead = {
        at: since,
        created: since,
        settled: false,
        primed: true,
        result: answer,
      }

      reads.set(key, entry)

      answer.then(
        () => {
          entry.settled = true
        },
        () => {
          entry.settled = true

          if (reads.get(key) === entry) reads.delete(key)
        },
      )
    },

    list: listRows,

    async count(resource: string, query = ''): Promise<number> {
      const shared = await sharedGet(`/${resource}${query}`, {
        accept: 'application/json',
        prefer: 'count=exact',
        range: '0-0',
      })

      const contentRange = shared.contentRange
      const match = contentRange?.match(/^(?:(\d+)-(\d+)|\*)\/(\d+)$/)
      const total = match ? Number(match[3]) : NaN
      const start = match?.[1] === undefined ? null : Number(match[1])
      const end = match?.[2] === undefined ? null : Number(match[2])

      if (
        !Number.isSafeInteger(total) ||
        (start !== null &&
          end !== null &&
          (!Number.isSafeInteger(start) ||
            !Number.isSafeInteger(end) ||
            start > end ||
            end >= total))
      ) {
        throw new DataClientError(
          'invalid_count',
          'The server did not return an exact count.',
          shared.status,
        )
      }

      return total
    },

    async rpc<T>(
      name: string,

      args: JsonObject,
      options?: { changeReason?: string },
    ): Promise<T> {
      const headers = {
        'content-type': 'application/json',
        accept: 'application/json',
        prefer: 'return=representation',
      }

      if (options?.changeReason)
        Object.assign(headers, { [CHANGE_REASON_HEADER]: options.changeReason })

      if (
        !(CHANGE_REASON_HEADER in headers) &&
        isBatchableRead('POST', `/rpc/${name}`)
      ) {
        const shared = await sharedRead({
          method: 'POST',
          path: `/rpc/${name}`,
          headers,
          body: JSON.stringify(args),
        })

        // SAFETY: the rpc endpoint returns the JSON body of the caller's result type.
        return (
          shared.status === 204 ? undefined : JSON.parse(shared.body)
        ) as T
      }

      const response = await request(`/rpc/${name}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(args),
      })

      // SAFETY: the rpc endpoint returns the JSON body of the caller's result type.
      return (response.status === 204 ? undefined : await response.json()) as T
    },

    async insert<T>(
      resource: string,

      row: JsonObject,
    ): Promise<T> {
      const response = await request(`/${resource}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          prefer: 'return=representation',
        },
        body: JSON.stringify(row),
      })

      // SAFETY: the insert endpoint returns the created row as the caller's row type.
      return (await response.json()) as T
    },

    async patch<T>(
      resource: string,
      query: string,

      row: JsonObject,
    ): Promise<T[]> {
      const response = await request(`/${resource}${query}`, {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          prefer: 'return=representation',
        },
        body: JSON.stringify(row),
      })

      // SAFETY: the patch endpoint returns the updated rows as the caller's row type.
      return (await response.json()) as T[]
    },

    async remove(resource: string, query: string): Promise<JsonValue[]> {
      const response = await request(`/${resource}${query}`, {
        method: 'DELETE',
        headers: {
          accept: 'application/json',
          prefer: 'return=representation',
        },
      })

      try {
        // SAFETY: the delete endpoint returns the removed rows as JSON values.
        return (await response.json()) as JsonValue[]
      } catch {
        return []
      }
    },
  }
}
