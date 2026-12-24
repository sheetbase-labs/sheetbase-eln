import { Client } from 'pg'
import { PooledClient } from '#/db/pool.server'
import { randomBytes } from 'node:crypto'
import { isIP } from 'node:net'
import { safeWebhookFetch } from './webhook-http.server'
import type { z } from 'zod'

import { env } from '#/env.server'
import { logger } from '#/lib/logger'
import {
  mapEventType,
  matchesFilter,
  buildEventPayload,
} from '#/lib/webhook-events'
import type {
  ChangeEventInput,
  WebhookEventPayload,
} from '#/lib/webhook-events'
import { runEventHookPass } from '#/lib/extensions/event-hook-pass.server'
import { signPayload, deriveWebhookSecretKey } from '#/lib/webhook-signing'
import { eventMessage, eventTeamsCard } from '#/lib/notification-channels'
import { sealSecret, openSecret } from '#/lib/connector-secrets.server'

const DELIVERY_TIMEOUT_MS = 30_000

const BACKOFF_BASE_MS = 1_000

const BACKOFF_MAX_MS = 300_000

const BACKOFF_JITTER = 0.2

export interface WebhookUrlVerdict {
  ok: boolean
  reason?: string
}

export function validateWebhookUrl(url: string): WebhookUrlVerdict {
  let parsed: URL

  try {
    parsed = new URL(url)
  } catch {
    return { ok: false, reason: 'invalid URL' }
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, reason: 'must be HTTPS' }
  }

  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'credentials in URL are not allowed' }
  }

  const hostname = parsed.hostname

  if (isIP(hostname)) {
    if (isPrivateOrLoopbackIP(hostname)) {
      return { ok: false, reason: 'private/loopback IP not allowed' }
    }
  } else {
    const lower = hostname.toLowerCase()

    if (
      lower === 'localhost' ||
      lower.endsWith('.local') ||
      lower.endsWith('.internal') ||
      lower === 'metadata.google.internal'
    ) {
      return { ok: false, reason: 'internal hostname not allowed' }
    }
  }

  return { ok: true }
}

function isPrivateOrLoopbackIP(ip: string): boolean {
  if (ip === '::1' || ip === '::') return true

  const v4part = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)
  const addr = v4part ? v4part[1] : ip

  if (isIP(addr) === 4) {
    const parts = addr.split('.').map(Number)

    if (parts[0] === 127) return true

    if (parts[0] === 10) return true

    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true

    if (parts[0] === 192 && parts[1] === 168) return true

    if (parts[0] === 169 && parts[1] === 254) return true

    if (parts[0] === 0) return true

    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true
  }

  if (isIP(ip) === 6) {
    const first = parseInt(ip.slice(0, 2), 16)

    if ((first & 0xfe) === 0xfc) return true

    if ((first & 0xff) === 0xfe) return true
  }

  return false
}

export function validateRedirect(
  location: string,
  baseUrl: string,
): WebhookUrlVerdict {
  let resolved: URL

  try {
    resolved = new URL(location, baseUrl)
  } catch {
    return { ok: false, reason: 'invalid redirect URL' }
  }

  return validateWebhookUrl(resolved.toString())
}

export interface WebhookSubscriptionRow {
  id: string
  workspace_id: string
  key: string
  url: string
  event_types: string[]
  max_retries: number
  failure_threshold: number
  status: string

  rate_limit_per_minute: number | null
  channel_type: 'webhook' | 'teams' | 'email'
  recipient_user_id: string | null
}

export interface WebhookDeliveryRow {
  id: string
  workspace_id: string
  subscription_id: string
  change_event_id: string
  event_type: string

  payload: Record<string, z.core.util.JSONType>
  body: string
  signature: string
  attempt: number
  status: string
  replay_of_delivery_id: string | null
  next_attempt_at: string | null
}

interface NotificationPayload {
  workspace_id: string
  sequence: number
  id: string
  entity_type: string
  operation: string
}

export function computeBackoff(
  attempt: number,
  baseMs: number = BACKOFF_BASE_MS,
  maxMs: number = BACKOFF_MAX_MS,
  jitter: number = BACKOFF_JITTER,
): number {
  const exponential = baseMs * Math.pow(2, attempt)
  const capped = Math.min(exponential, maxMs)
  const jitterAmount = capped * jitter * (Math.random() * 2 - 1)

  return Math.max(0, Math.round(capped + jitterAmount))
}

export interface DeliveryResult {
  success: boolean
  responseStatus?: number
  responseBody?: string
  errorCode?: string
  errorMessage?: string
}

export type WebhookTransport = (
  url: string,
  init: RequestInit,
) => Promise<Response>

const sendWebhook: WebhookTransport = (url, init) => safeWebhookFetch(url, init)

export async function attemptDelivery(
  url: string,
  body: string,
  signature: string,
  timeoutMs: number = DELIVERY_TIMEOUT_MS,
  maxRedirects: number = 3,
  idempotencyKey?: string,
  transport: WebhookTransport = sendWebhook,
): Promise<DeliveryResult> {
  const urlCheck = validateWebhookUrl(url)

  if (!urlCheck.ok) {
    return {
      success: false,
      errorCode: 'ssrf_blocked',
      errorMessage: `Webhook URL rejected: ${urlCheck.reason}`,
    }
  }

  let currentUrl = url

  for (let redirectCount = 0; redirectCount <= maxRedirects; redirectCount++) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)

    try {
      const headers = new Headers({ 'content-type': 'application/json' })

      if (signature) headers.set('x-sheetbase-signature', signature)
      headers.set('x-sheetbase-event', 'change')

      if (idempotencyKey) headers.set('x-sheetbase-event-id', idempotencyKey)
      headers.set('user-agent', 'Sheetbase-Webhook/1.0')

      const response = await transport(currentUrl, {
        method: 'POST',
        headers,
        body,
        signal: controller.signal,
        redirect: 'manual',
      })

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location')

        if (!location) {
          return {
            success: false,
            responseStatus: response.status,
            errorCode: 'redirect_error',
            errorMessage: 'Redirect response missing Location header',
          }
        }

        if (redirectCount >= maxRedirects) {
          return {
            success: false,
            responseStatus: response.status,
            errorCode: 'redirect_error',
            errorMessage: `Too many redirects (max ${maxRedirects})`,
          }
        }

        const redirectCheck = validateRedirect(location, currentUrl)

        if (!redirectCheck.ok) {
          return {
            success: false,
            responseStatus: response.status,
            errorCode: 'ssrf_blocked',
            errorMessage: `Redirect target rejected: ${redirectCheck.reason}`,
          }
        }

        const resolved = new URL(location, currentUrl).toString()
        currentUrl = resolved
        continue
      }

      const responseText = await response.text().catch(() => '')

      if (response.status >= 200 && response.status < 300) {
        return {
          success: true,
          responseStatus: response.status,
          responseBody: responseText.slice(0, 10_000),
        }
      }

      return {
        success: false,
        responseStatus: response.status,
        responseBody: responseText.slice(0, 10_000),
        errorCode: 'http_error',
        errorMessage: `HTTP ${response.status}`,
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return {
          success: false,
          errorCode: 'timeout',
          errorMessage: `Request timed out after ${timeoutMs}ms`,
        }
      }

      return {
        success: false,
        errorCode: 'delivery_error',
        errorMessage:
          err instanceof Error ? err.message : 'Unknown delivery error',
      }
    } finally {
      clearTimeout(timer)
    }
  }

  return {
    success: false,
    errorCode: 'redirect_error',
    errorMessage: 'Exceeded maximum redirects',
  }
}

export async function findMatchingSubscriptions(
  workspaceId: string,
  eventType: string,
  connectionString: string = env.DATABASE_URL,
  eventCreatedAt?: string,
): Promise<WebhookSubscriptionRow[]> {
  const client = new PooledClient({ connectionString })
  await client.connect()

  try {
    const { rows } = await client.query<WebhookSubscriptionRow>(
      `SELECT id, workspace_id, key, url, event_types, max_retries,
              failure_threshold, status, rate_limit_per_minute,
              channel_type, recipient_user_id
         FROM api.webhook_subscriptions
        WHERE workspace_id = $1 AND status = 'active'
          AND ($2::timestamptz IS NULL OR created_at <= $2)`,
      [workspaceId, eventCreatedAt ?? null],
    )

    return rows.filter((sub) => matchesFilter(eventType, sub.event_types))
  } finally {
    await client.end()
  }
}

export async function getSigningSecret(
  subscriptionId: string,
  connectionString: string = env.DATABASE_URL,
): Promise<string | null> {
  const client = new PooledClient({ connectionString })
  await client.connect()

  try {
    const { rows } = await client.query<{ ciphertext: Buffer }>(
      `SELECT ciphertext FROM internal.webhook_secrets
        WHERE subscription_id = $1 AND secret_name = 'signing_secret'`,
      [subscriptionId],
    )

    if (rows.length === 0) return null
    const stored = rows[0].ciphertext.toString('utf8')

    if (stored.startsWith('v1.')) {
      const key = webhookSecretKey()

      return openSecret(stored, key)
    }

    const key = webhookSecretKey()
    const sealed = sealSecret(stored, key)
    await client.query(
      `UPDATE internal.webhook_secrets
          SET ciphertext = $1, updated_at = now()
        WHERE subscription_id = $2 AND secret_name = 'signing_secret'`,
      [Buffer.from(sealed, 'utf8'), subscriptionId],
    )

    return stored
  } finally {
    await client.end()
  }
}

export function sealWebhookSecret(plaintext: string): string {
  return sealSecret(plaintext, webhookSecretKey())
}

/**
 * Rotates a subscription's signing secret, storing it sealed from the first
 * write. Returns the raw secret, which the caller shows exactly once.
 */
export async function rotateSealedWebhookSecret(
  client: {
    query: (sql: string, params: unknown[]) => Promise<{ rows: unknown[] }>
  },
  workspaceId: string,
  subscriptionId: string,
): Promise<{ rows: unknown[]; signingSecret: string }> {
  const signingSecret = randomBytes(32).toString('hex')

  const { rows } = await client.query(
    `SELECT api.rotate_webhook_secret($1::uuid, $2::uuid, $3::text) AS result`,
    [workspaceId, subscriptionId, sealWebhookSecret(signingSecret)],
  )

  return { rows, signingSecret }
}

function webhookSecretKey(): Buffer {
  const master = process.env.BETTER_AUTH_SECRET

  if (!master || master.length === 0) {
    throw new Error('BETTER_AUTH_SECRET is not configured.')
  }

  return deriveWebhookSecretKey(master)
}

export async function createDeliveryRecord(
  workspaceId: string,
  subscriptionId: string,
  changeEventId: string,
  eventType: string,
  payload: WebhookEventPayload,
  body: string,
  signature: string,
  connectionString: string = env.DATABASE_URL,
): Promise<WebhookDeliveryRow | null> {
  const client = new PooledClient({ connectionString })
  await client.connect()

  try {
    const { rows } = await client.query<WebhookDeliveryRow>(
      `INSERT INTO api.webhook_deliveries
         (workspace_id, subscription_id, change_event_id, event_type,
          payload, body, signature, attempt, status, next_attempt_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 0, 'pending', now())
       ON CONFLICT (subscription_id, change_event_id)
         WHERE replay_of_delivery_id IS NULL
       DO NOTHING
       RETURNING *`,
      [
        workspaceId,
        subscriptionId,
        changeEventId,
        eventType,
        JSON.stringify(payload),
        body,
        signature,
      ],
    )

    return rows.length > 0 ? rows[0] : null
  } finally {
    await client.end()
  }
}

export async function recordDeliveryResult(
  workspaceId: string,
  deliveryId: string,
  result: DeliveryResult,
  attempt: number,
  maxRetries: number,
  connectionString: string = env.DATABASE_URL,
  transaction?: PooledClient,
): Promise<void> {
  const client = transaction ?? new PooledClient({ connectionString })

  if (!transaction) await client.connect()

  try {
    if (result.success) {
      await client.query(
        `SELECT api.record_webhook_delivery_result($1, $2, $3, $4, $5, NULL, NULL, NULL)`,
        [
          workspaceId,
          deliveryId,
          'delivered',
          result.responseStatus ?? null,
          result.responseBody ?? null,
        ],
      )
    } else {
      const shouldRetry = attempt < maxRetries
      const status = shouldRetry ? 'retrying' : 'dead_letter'

      const nextAttemptAt = shouldRetry
        ? new Date(Date.now() + computeBackoff(attempt))
        : null

      await client.query(
        `SELECT api.record_webhook_delivery_result($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          workspaceId,
          deliveryId,
          status,
          result.responseStatus ?? null,
          result.responseBody ?? null,
          result.errorCode ?? null,
          result.errorMessage ?? null,
          nextAttemptAt,
        ],
      )
      logger[shouldRetry ? 'warn' : 'error'](
        shouldRetry
          ? 'webhook delivery failed, will retry'
          : 'webhook delivery dead-lettered',
        {
          workspace_id: workspaceId,
          delivery_id: deliveryId,
          attempt,
          max_retries: maxRetries,
          response_status: result.responseStatus ?? null,
          error_code: result.errorCode ?? null,
        },
      )
    }
  } finally {
    if (!transaction) await client.end()
  }
}

export async function countRecentAttempts(
  subscriptionId: string,
  excludeDeliveryId: string | null,
  includeSelf: boolean,
  connectionString: string = env.DATABASE_URL,
  transaction?: PooledClient,
): Promise<number> {
  const client = transaction ?? new PooledClient({ connectionString })

  if (!transaction) await client.connect()

  try {
    const { rows } = await client.query<{ n: number }>(
      `SELECT count(*)::int AS n
         FROM api.webhook_deliveries
        WHERE subscription_id = $1
          AND (
            (updated_at > now() - interval '1 minute'
              AND (attempt > 0 OR status = 'delivered'))
            OR (claimed_at > now() - interval '1 minute'
              AND status IN ('pending', 'retrying'))
          )
          AND ($2 OR id <> $3)`,
      [subscriptionId, includeSelf, excludeDeliveryId],
    )

    return rows[0].n
  } finally {
    if (!transaction) await client.end()
  }
}

async function deliverByEmail(
  sub: WebhookSubscriptionRow,
  eventRow: ChangeEventInput,
  eventType: string,
  payload: WebhookEventPayload,
  connectionString: string,
): Promise<void> {
  const message = eventMessage(
    { eventType, createdAt: eventRow.createdAt },
    env.BETTER_AUTH_URL,
  )

  const record = await createDeliveryRecord(
    sub.workspace_id,
    sub.id,
    eventRow.id,
    eventType,
    payload,
    message.body,
    '',
    connectionString,
  )

  if (!record) return

  if (!sub.recipient_user_id) {
    await recordDeliveryResult(
      sub.workspace_id,
      record.id,
      {
        success: false,
        errorCode: 'no_recipient',
        errorMessage: 'This email subscription has no recipient.',
      },
      1,
      1,
      connectionString,
    )

    return
  }

  const client = new PooledClient({ connectionString })
  await client.connect()

  try {
    await client.query('BEGIN')
    await client.query(
      'SELECT internal.enqueue_email_delivery($1, $2, $3, $4, $5)',
      [
        sub.workspace_id,
        sub.recipient_user_id,
        eventType,
        message.title,
        message.body,
      ],
    )
    await client.query(
      `UPDATE api.webhook_deliveries
          SET status = 'delivered', delivered_at = now(),
              next_attempt_at = NULL, updated_at = now()
        WHERE id = $1`,
      [record.id],
    )
    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw err
  } finally {
    await client.end()
  }
}

export async function processChangeEvent(
  notification: NotificationPayload,
  connectionString: string = env.DATABASE_URL,
): Promise<boolean> {
  const eventClient = new PooledClient({ connectionString })
  await eventClient.connect()
  let eventRow: ChangeEventInput | null = null

  try {
    const { rows } = await eventClient.query(
      `SELECT id, workspace_id, sequence, entity_type, entity_uuid,
              operation, record_id, project_id, actor_user_id,
              actor_credential_id, client_id, payload, created_at::text
         FROM api.change_events
        WHERE id = $1`,
      [notification.id],
    )

    if (rows.length === 0) return false
    const row = rows[0]
    eventRow = {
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
  } finally {
    await eventClient.end()
  }

  const eventType = mapEventType(
    eventRow.entityType,
    eventRow.operation,
    eventRow.payload,
  )

  if (!eventType) return false

  const subscriptions = await findMatchingSubscriptions(
    eventRow.workspaceId,
    eventType,
    connectionString,
    eventRow.createdAt,
  )

  if (subscriptions.length === 0) return false

  const eventPayload = buildEventPayload(
    eventRow,
    eventType,
    env.BETTER_AUTH_URL,
  )

  const webhookBody = JSON.stringify(eventPayload)

  for (const sub of subscriptions) {
    try {
      if (sub.channel_type === 'email') {
        await deliverByEmail(
          sub,
          eventRow,
          eventType,
          eventPayload,
          connectionString,
        )
        continue
      }

      const body =
        sub.channel_type === 'teams'
          ? JSON.stringify(
              eventTeamsCard(
                { eventType, createdAt: eventRow.createdAt },
                env.BETTER_AUTH_URL,
              ),
            )
          : webhookBody

      const secret = await getSigningSecret(sub.id, connectionString)

      const unsignable = !secret && sub.channel_type !== 'teams'
      const signature = secret ? signPayload(body, secret) : ''

      const delivery = await createDeliveryRecord(
        sub.workspace_id,
        sub.id,
        eventRow.id,
        eventType,
        eventPayload,
        body,
        signature,
        connectionString,
      )

      if (unsignable && delivery) {
        logger.warn('webhook: no signing secret for subscription', {
          workspace_id: sub.workspace_id,
          subscriptionId: sub.id,
        })
        await recordDeliveryResult(
          sub.workspace_id,
          delivery.id,
          {
            success: false,
            errorCode: 'no_signing_secret',
            errorMessage:
              'This webhook has no signing secret, so the event was not sent.',
          },
          1,
          1,
          connectionString,
        )
      }
    } catch (err) {
      logger.error('webhook delivery error', {
        workspace_id: sub.workspace_id,
        subscriptionId: sub.id,
        eventType,
        error: err instanceof Error ? err.message : String(err),
      })
    }
  }

  return true
}

// Must exceed the worst-case duration of one attemptDelivery call: a 30s
// timeout across the initial request plus up to 3 redirects is 120s.
const CLAIM_LEASE_INTERVAL = '3 minutes'

interface ClaimedDelivery {
  id: string
  workspace_id: string
  change_event_id: string
  body: string
  signature: string
  attempt: number
  url: string
  max_retries: number
}

async function claimDueDelivery(
  client: PooledClient,
  connectionString: string,
): Promise<ClaimedDelivery | 'deferred' | null> {
  await client.query('BEGIN')

  try {
    const { rows } = await client.query(
      `SELECT d.id, d.workspace_id, d.subscription_id, d.change_event_id,
              d.body, d.signature, d.attempt, d.status,
              s.url, s.max_retries, s.rate_limit_per_minute
         FROM api.webhook_deliveries d
         JOIN api.webhook_subscriptions s ON s.id = d.subscription_id
        WHERE d.status IN ('pending', 'retrying')
          AND s.channel_type <> 'email'
          AND d.next_attempt_at IS NOT NULL
          AND d.next_attempt_at <= now()
          AND s.status = 'active'
        ORDER BY d.next_attempt_at ASC
        LIMIT 1
        FOR UPDATE OF d SKIP LOCKED`,
    )

    const row = rows[0]

    if (!row) {
      await client.query('COMMIT')

      return null
    }

    if (row.rate_limit_per_minute) {
      await client.query(
        `SELECT pg_advisory_xact_lock(hashtext('webhook_rate_limit'), hashtext($1))`,
        [row.subscription_id],
      )

      const recent = await countRecentAttempts(
        row.subscription_id,
        row.id,
        row.status !== 'pending',
        connectionString,
        client,
      )

      if (recent >= row.rate_limit_per_minute) {
        await client.query(
          `UPDATE api.webhook_deliveries
              SET next_attempt_at = now() + interval '1 minute', updated_at = now()
            WHERE id = $1`,
          [row.id],
        )
        await client.query('COMMIT')

        return 'deferred'
      }
    }

    await client.query(
      `UPDATE api.webhook_deliveries
          SET claimed_at = now(),
              next_attempt_at = now() + interval '${CLAIM_LEASE_INTERVAL}',
              updated_at = now()
        WHERE id = $1`,
      [row.id],
    )
    await client.query('COMMIT')

    return row
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  }
}

export async function processRetries(
  connectionString: string = env.DATABASE_URL,
  batchSize: number = 50,
): Promise<number> {
  const client = new PooledClient({ connectionString })
  await client.connect()
  let processed = 0

  try {
    for (let selected = 0; selected < batchSize; selected++) {
      const row = await claimDueDelivery(client, connectionString)

      if (!row) break

      if (row === 'deferred') continue

      // No transaction or row lock is held while the receiver responds.
      const result = await attemptDelivery(
        row.url,
        row.body,
        row.signature,
        DELIVERY_TIMEOUT_MS,
        3,
        row.change_event_id,
      )

      await client.query('BEGIN')

      try {
        await recordDeliveryResult(
          row.workspace_id,
          row.id,
          result,
          row.attempt,
          row.max_retries,
          connectionString,
          client,
        )
        await client.query('COMMIT')
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {})
        throw error
      }

      processed++
    }
  } finally {
    await client.end()
  }

  return processed
}

const CATCHUP_BATCH_SIZE = 500

const EVENT_HOOK_INTERVAL_MS = 15_000
const RECONNECT_DELAY_MS = 5_000

export async function reconcileWebhookDeliveries(
  connectionString: string = env.DATABASE_URL,
): Promise<number> {
  const client = new PooledClient({ connectionString })
  await client.connect()
  let processed = 0

  try {
    const entityTypes = [
      'record',
      'dataset',
      'dataset_version',
      'review_submission',
      'review_decision',
      'signature',
      'sheet_instance',
      'project',
      'sheet_definition',
      'sheet_definition_version',
      'notebook_template',
      'notebook_template_version',
    ]

    const { rows: activeSubs } = await client.query<{
      id: string
      workspace_id: string
      reconciled_through_sequence: string
    }>(
      `SELECT id, workspace_id, reconciled_through_sequence::text
         FROM api.webhook_subscriptions
        WHERE status = 'active'`,
    )

    if (activeSubs.length === 0) return 0

    const subsByWorkspace = new Map<string, string[]>()
    let minCursor = BigInt(activeSubs[0].reconciled_through_sequence)

    for (const sub of activeSubs) {
      const ids = subsByWorkspace.get(sub.workspace_id) ?? []
      ids.push(sub.id)
      subsByWorkspace.set(sub.workspace_id, ids)

      const cursor = BigInt(sub.reconciled_through_sequence)

      if (cursor < minCursor) minCursor = cursor
    }

    const activeSubIds = activeSubs.map((sub) => sub.id)
    const failedWorkspaces = new Set<string>()
    const advancedSequence = new Map<string, bigint>()
    let afterSequence = minCursor.toString()
    let afterId = '00000000-0000-0000-0000-000000000000'

    for (;;) {
      const { rows } = await client.query(
        `SELECT ce.id, ce.workspace_id, ce.sequence::text AS sequence,
                ce.entity_type, ce.operation
         FROM api.change_events ce
        WHERE (ce.sequence, ce.id) > ($1::bigint, $3::uuid)
          AND ce.entity_type = ANY($2::text[])
          AND EXISTS (
            SELECT 1 FROM api.webhook_subscriptions s
             WHERE s.id = ANY($4::uuid[])
               AND s.workspace_id = ce.workspace_id
               AND s.status = 'active'
               AND s.created_at <= ce.created_at
               AND ce.sequence > s.reconciled_through_sequence
               AND NOT EXISTS (
                 SELECT 1 FROM api.webhook_deliveries wd
                  WHERE wd.change_event_id = ce.id AND wd.subscription_id = s.id
                    AND wd.replay_of_delivery_id IS NULL
               )
          )
        ORDER BY ce.sequence ASC, ce.id ASC
        LIMIT ${CATCHUP_BATCH_SIZE}`,
        [afterSequence, entityTypes, afterId, activeSubIds],
      )

      if (rows.length === 0) break
      afterSequence = String(rows[rows.length - 1].sequence)
      afterId = rows[rows.length - 1].id

      for (const row of rows) {
        try {
          await processChangeEvent(
            {
              workspace_id: row.workspace_id,
              sequence: Number(row.sequence),
              id: row.id,
              entity_type: row.entity_type,
              operation: row.operation,
            },
            connectionString,
          )

          if (!failedWorkspaces.has(row.workspace_id))
            advancedSequence.set(row.workspace_id, BigInt(row.sequence))
          processed++
        } catch (err) {
          failedWorkspaces.add(row.workspace_id)
          logger.error('webhook catch-up: error processing event', {
            eventId: row.id,
            error: err instanceof Error ? err.message : String(err),
          })
        }
      }
    }

    for (const [workspaceId, sequence] of advancedSequence) {
      const subIds = subsByWorkspace.get(workspaceId)

      if (!subIds?.length) continue
      await client.query(
        `UPDATE api.webhook_subscriptions
            SET reconciled_through_sequence =
                  GREATEST(reconciled_through_sequence, $2::bigint)
          WHERE id = ANY($1::uuid[]) AND status = 'active'`,
        [subIds, sequence.toString()],
      )
    }

    if (processed > 0) {
      logger.info('webhook startup catch-up processed', { count: processed })
    }
  } finally {
    await client.end()
  }

  return processed
}

const WEBHOOK_ENGINE_STOP = Symbol.for('sheetbase.webhook-delivery.stop')

type WebhookEngineGlobal = typeof globalThis & {
  [WEBHOOK_ENGINE_STOP]?: () => Promise<void>
}

export function startWebhookDeliveryEngine(
  connectionString: string = env.DATABASE_URL,
  retryIntervalMs: number = 60_000,
): () => Promise<void> {
  // SAFETY: `globalThis` is the one process object Node runs; the symbol key is

  const registry = globalThis as WebhookEngineGlobal
  const running = registry[WEBHOOK_ENGINE_STOP]

  if (running) return running

  let listenClient: Client | null = null
  let retryTimer: ReturnType<typeof setInterval> | null = null
  let hookTimer: ReturnType<typeof setInterval> | null = null
  let hookPassRunning = false
  let stopped = false
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null
  let draining: Promise<void> | null = null
  let notifications = 0

  async function drainPending(): Promise<void> {
    let observed: number

    do {
      observed = notifications
      await reconcileWebhookDeliveries(connectionString)

      while (!stopped && (await processRetries(connectionString)) > 0) {
        // Drain all due batches, not just the first 50 rows.
      }
    } while (!stopped && observed !== notifications)
  }

  function drain(): Promise<void> {
    if (stopped) return Promise.resolve()

    if (draining) return draining
    draining = drainPending().finally(() => {
      draining = null
    })

    return draining
  }

  async function handleNotification(msg: { payload?: string }) {
    if (!msg.payload || stopped) return

    try {
      notifications++
      await drain()
    } catch (err) {
      logger.error('webhook listen: error processing notification', {
        error: err instanceof Error ? err.message : String(err),
      })
    }
  }

  async function connectListener(): Promise<void> {
    if (stopped) return
    listenClient = new Client({ connectionString })
    listenClient.on('notification', handleNotification)
    listenClient.on('error', (err) => {
      if (stopped) return
      logger.error('webhook LISTEN connection error', {
        error: err instanceof Error ? err.message : String(err),
      })

      scheduleReconnect()
    })
    listenClient.on('end', () => {
      if (stopped) return
      logger.warn('webhook LISTEN connection ended, reconnecting')
      scheduleReconnect()
    })
    await listenClient.connect()
    await listenClient.query('LISTEN sheetbase_change')
    logger.info('webhook LISTEN connected')
  }

  function scheduleReconnect(): void {
    if (stopped || reconnectTimer) return
    reconnectTimer = setTimeout(async () => {
      reconnectTimer = null

      if (stopped) return

      try {
        if (listenClient) {
          try {
            await listenClient.end()
          } catch {
            /* best effort */
          }

          listenClient = null
        }

        await connectListener()
        await drain()
      } catch (err) {
        logger.error('webhook reconnect failed', {
          error: err instanceof Error ? err.message : String(err),
        })
        scheduleReconnect()
      }
    }, RECONNECT_DELAY_MS)
  }

  async function start() {
    try {
      await connectListener()
      await drain()
    } catch (err) {
      logger.error('webhook LISTEN initial connect failed', {
        error: err instanceof Error ? err.message : String(err),
      })
      scheduleReconnect()
    }

    if (stopped) return

    retryTimer = setInterval(async () => {
      if (stopped) return

      try {
        await drain()
      } catch (err) {
        logger.error('webhook retry processor error', {
          error: err instanceof Error ? err.message : String(err),
        })
      }
    }, retryIntervalMs)

    hookTimer = setInterval(() => {
      if (stopped || hookPassRunning) return
      hookPassRunning = true
      runEventHookPass(connectionString)
        .catch((err) => {
          logger.error('plugin reactions: pass failed', {
            error: err instanceof Error ? err.message : String(err),
          })
        })
        .finally(() => {
          hookPassRunning = false
        })
    }, EVENT_HOOK_INTERVAL_MS)

    logger.info('webhook delivery engine started')
  }

  const stop = async () => {
    stopped = true

    if (retryTimer) clearInterval(retryTimer)

    if (hookTimer) clearInterval(hookTimer)

    if (reconnectTimer) clearTimeout(reconnectTimer)
    await started.catch(() => {})
    await draining?.catch(() => {})

    if (listenClient) {
      try {
        await listenClient.query('UNLISTEN sheetbase_change')
      } catch {
        /* best effort */
      }

      try {
        await listenClient.end()
      } catch {
        /* best effort */
      }
    }

    if (registry[WEBHOOK_ENGINE_STOP] === stop) {
      delete registry[WEBHOOK_ENGINE_STOP]
    }

    logger.info('webhook delivery engine stopped')
  }

  registry[WEBHOOK_ENGINE_STOP] = stop
  const started = start()

  return stop
}
