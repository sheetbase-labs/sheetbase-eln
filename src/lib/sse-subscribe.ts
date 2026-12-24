import { Client } from 'pg'
import type { PoolClient } from 'pg'
import { z } from 'zod'

import { getPool } from '#/db/pool.server'
import { env } from '#/env.server'
import { logger } from '#/lib/logger'
import type {
  ChangeEventWire,
  ReplayResult,
  Unsubscribe,
} from '#/lib/sse-events'

export interface ChangeEventRow {
  id: string
  workspace_id: string
  sequence: string
  entity_type: string
  entity_uuid: string
  operation: string
  record_id: string | null
  project_id: string | null
  actor_user_id: string | null
  actor_credential_id: string | null
  client_id: string | null

  payload: Record<string, z.core.util.JSONType>
  created_at: string
}

export function mapChangeEventRow(row: ChangeEventRow): ChangeEventWire {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    sequence: Number(row.sequence),
    entityType: row.entity_type,
    entityUuid: row.entity_uuid,
    operation: row.operation,
    recordId: row.record_id,
    projectId: row.project_id,
    actorUserId: row.actor_user_id,
    actorCredentialId: row.actor_credential_id,
    clientId: row.client_id,
    payload: row.payload,
    createdAt: row.created_at,
  }
}

async function withAuthenticatedUser<T>(
  connectionString: string,
  workspaceId: string,
  userId: string,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await getPool(connectionString).connect()

  try {
    await client.query('BEGIN')
    await client.query('SET LOCAL ROLE authenticated')
    await client.query(`SELECT set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({
        role: 'authenticated',
        sub: userId,
        workspace_id: workspaceId,
      }),
    ])
    const result = await fn(client)
    await client.query('COMMIT')

    return result
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    client.release()
  }
}

export async function readChangeEvents(
  workspaceId: string,
  userId: string,
  afterSeq: number,
  limit: number,
  connectionString: string = env.DATABASE_URL,
): Promise<ReplayResult> {
  return withAuthenticatedUser(
    connectionString,
    workspaceId,
    userId,
    async (client) => {
      const rows = await client.query<ChangeEventRow>(
        `SELECT * FROM api.change_events
          WHERE workspace_id = $1 AND sequence > $2
          ORDER BY sequence ASC
          LIMIT $3`,
        [workspaceId, afterSeq, limit],
      )

      const minSeq = await client.query<{ min: string | null }>(
        `SELECT min(sequence)::text AS min FROM api.change_events WHERE workspace_id = $1`,
        [workspaceId],
      )

      const earliestAvailableSeq = minSeq.rows[0].min
        ? Number(minSeq.rows[0].min)
        : 0

      const events = rows.rows.map(mapChangeEventRow)
      const hasMore = events.length === limit

      return { events, hasMore, earliestAvailableSeq }
    },
  )
}

export async function latestChangeEventSequence(
  workspaceId: string,
  userId: string,
  connectionString: string = env.DATABASE_URL,
): Promise<number> {
  return withAuthenticatedUser(
    connectionString,
    workspaceId,
    userId,
    async (client) => {
      const result = await client.query<{ max: string | null }>(
        `SELECT max(sequence)::text AS max FROM api.change_events WHERE workspace_id = $1`,
        [workspaceId],
      )

      return result.rows[0].max ? Number(result.rows[0].max) : 0
    },
  )
}

const notificationPayloadSchema = z.object({
  workspace_id: z.string(),
  sequence: z.number(),
  id: z.string(),
  entity_type: z.string(),
  operation: z.string(),
})

type NotificationPayload = z.infer<typeof notificationPayloadSchema>

type Subscriber =
  | {
      kind: 'events'
      workspaceId: string
      userId: string
      onEvent: (event: ChangeEventWire) => void
    }
  | { kind: 'wake'; workspaceId: string; onWake: () => void }

interface Listener {
  subscribers: Set<Subscriber>
  client: Client | null
  connecting: Promise<void> | null
  retry: ReturnType<typeof setTimeout> | null
  pending: NotificationPayload[]
  flushing: boolean
}

const listeners = new Map<string, Listener>()
const RECONNECT_DELAY_MS = 2_000

const DELIVERY_ID_CHUNK = 500

// Each person watching reads with their own permissions, so each needs a
// connection. Keep a burst to a couple at a time so the rest of the app still
// gets the pool.
const DELIVERY_CONCURRENCY = 2

async function runLimited(
  jobs: Array<() => Promise<void>>,
  limit: number,
): Promise<Array<PromiseSettledResult<void>>> {
  const results: Array<PromiseSettledResult<void>> = []

  for (let start = 0; start < jobs.length; start += limit) {
    const round = jobs.slice(start, start + limit).map((job) => job())

    results.push(...(await Promise.allSettled(round)))
  }

  return results
}

/**
 * Hand a burst of change notifications to the people watching, reading the
 * events in as few queries as possible. A bulk write commits thousands of
 * events at once; one connection per event per watcher used up the whole
 * connection pool and made every other request fail until it drained.
 */
async function deliverBatch(
  listener: Listener,
  connectionString: string,
  batch: NotificationPayload[],
): Promise<void> {
  const idsByWorkspace = new Map<string, string[]>()

  for (const payload of batch) {
    const ids = idsByWorkspace.get(payload.workspace_id) ?? []
    ids.push(payload.id)
    idsByWorkspace.set(payload.workspace_id, ids)
  }

  const jobs: Array<() => Promise<void>> = []

  for (const [workspaceId, ids] of idsByWorkspace) {
    const callbacksByUser = new Map<
      string,
      Array<(e: ChangeEventWire) => void>
    >()

    for (const subscriber of listener.subscribers) {
      if (subscriber.workspaceId !== workspaceId) continue

      if (subscriber.kind === 'wake') {
        try {
          subscriber.onWake()
        } catch (error) {
          logger.warn('live event wakeup failed', {
            message: error instanceof Error ? error.message : String(error),
          })
        }

        continue
      }

      const callbacks = callbacksByUser.get(subscriber.userId) ?? []
      callbacks.push(subscriber.onEvent)
      callbacksByUser.set(subscriber.userId, callbacks)
    }

    for (const [userId, callbacks] of callbacksByUser) {
      jobs.push(() =>
        deliverToUser(connectionString, workspaceId, userId, ids, callbacks),
      )
    }
  }

  const results = await runLimited(jobs, DELIVERY_CONCURRENCY)

  for (const result of results) {
    if (result.status === 'rejected') {
      logger.warn('live event delivery failed', {
        message:
          result.reason instanceof Error
            ? result.reason.message
            : String(result.reason),
      })
    }
  }
}

async function deliverToUser(
  connectionString: string,
  workspaceId: string,
  userId: string,
  ids: string[],
  callbacks: Array<(e: ChangeEventWire) => void>,
): Promise<void> {
  for (let start = 0; start < ids.length; start += DELIVERY_ID_CHUNK) {
    const chunk = ids.slice(start, start + DELIVERY_ID_CHUNK)

    const { rows } = await withAuthenticatedUser(
      connectionString,
      workspaceId,
      userId,
      (client) =>
        client.query<ChangeEventRow>(
          `SELECT * FROM api.change_events WHERE id = ANY($1::uuid[]) ORDER BY sequence ASC`,
          [chunk],
        ),
    )

    for (const row of rows) {
      const event = mapChangeEventRow(row)

      for (const callback of callbacks) callback(event)
    }
  }
}

/**
 * One delivery runs at a time per listener. Notifications that arrive while
 * it reads are kept and sent together in the next round, so a burst costs a
 * few queries, not one per event.
 */
async function flushPending(
  listener: Listener,
  connectionString: string,
): Promise<void> {
  if (listener.flushing) return
  listener.flushing = true

  try {
    while (listener.pending.length > 0) {
      const batch = listener.pending.splice(0)

      await deliverBatch(listener, connectionString, batch).catch((error) =>
        logger.warn('live event delivery failed', {
          message: error instanceof Error ? error.message : String(error),
        }),
      )
    }
  } finally {
    listener.flushing = false
  }
}

function scheduleReconnect(listener: Listener, connectionString: string) {
  if (listener.retry || listener.subscribers.size === 0) return
  listener.retry = setTimeout(() => {
    listener.retry = null
    void ensureConnected(listener, connectionString).catch(() =>
      scheduleReconnect(listener, connectionString),
    )
  }, RECONNECT_DELAY_MS)
  listener.retry.unref()
}

function ensureConnected(
  listener: Listener,
  connectionString: string,
): Promise<void> {
  if (listener.client) return Promise.resolve()

  if (listener.connecting) return listener.connecting
  listener.connecting = (async () => {
    const client = new Client({ connectionString })
    client.on('notification', (msg) => {
      if (!msg.payload) return

      try {
        const payload = notificationPayloadSchema.parse(JSON.parse(msg.payload))
        listener.pending.push(payload)
        void flushPending(listener, connectionString)
      } catch {
        /* malformed payload: ignore */
      }
    })

    const lost = () => {
      if (listener.client !== client) return
      listener.client = null
      client.removeAllListeners()
      client.on('error', () => {})
      client.end().catch(() => {})
      scheduleReconnect(listener, connectionString)
    }

    client.on('error', (error) => {
      logger.warn('live event connection error', { message: error.message })
      lost()
    })
    client.on('end', lost)

    try {
      await client.connect()
      await client.query('LISTEN sheetbase_change')
      listener.client = client
    } catch (error) {
      client.removeAllListeners()
      client.on('error', () => {})
      client.end().catch(() => {})
      throw error
    } finally {
      listener.connecting = null
    }
  })()

  return listener.connecting
}

async function register(
  subscriber: Subscriber,
  connectionString: string,
): Promise<Unsubscribe> {
  let listener = listeners.get(connectionString)

  if (!listener) {
    listener = {
      subscribers: new Set(),
      client: null,
      connecting: null,
      retry: null,
      pending: [],
      flushing: false,
    }
    listeners.set(connectionString, listener)
  }

  const active = listener
  active.subscribers.add(subscriber)

  try {
    await ensureConnected(active, connectionString)
  } catch (error) {
    active.subscribers.delete(subscriber)
    throw error
  }

  return async () => {
    if (!active.subscribers.delete(subscriber)) return

    if (active.subscribers.size > 0) return

    if (active.retry) {
      clearTimeout(active.retry)
      active.retry = null
    }

    const client = active.client
    active.client = null
    listeners.delete(connectionString)

    if (client) {
      client.removeAllListeners()
      client.on('error', () => {})
      await client.end().catch(() => {})
    }
  }
}

export function subscribeToChangeEvents(
  workspaceId: string,
  userId: string,
  onEvent: (event: ChangeEventWire) => void,
  connectionString: string = env.DATABASE_URL,
): Promise<Unsubscribe> {
  return register(
    { kind: 'events', workspaceId, userId, onEvent },
    connectionString,
  )
}

/** Wakeup signal only: never carries row data to the caller. */
export function subscribeToWorkspaceWakeups(
  workspaceId: string,
  onWake: () => void,
  connectionString: string = env.DATABASE_URL,
): Promise<Unsubscribe> {
  return register({ kind: 'wake', workspaceId, onWake }, connectionString)
}
