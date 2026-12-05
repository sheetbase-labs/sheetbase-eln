// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { channelBody } from './notification-channels'
import {
  computeBackoff,
  attemptDelivery,
  rotateSealedWebhookSecret,
} from './webhook-delivery'
import { openSecret } from './connector-secrets.server'
import { deriveWebhookSecretKey } from './webhook-signing'
import type { WebhookTransport } from './webhook-delivery'

vi.hoisted(() => {
  process.env.DATABASE_URL = 'postgresql://localhost:5432/test'
  process.env.FORMULA_DATABASE_URL = 'postgresql://localhost:5432/test'
  process.env.BETTER_AUTH_SECRET = 'test-secret-test-secret-test-secret'
  process.env.PGRST_JWT_SECRET = 'test-jwt-secret-test-jwt-secret-000'
})

const reply =
  (status: number): WebhookTransport =>
  async () =>
    new Response('ok', { status })

describe('computeBackoff', () => {
  it('returns a positive number for attempt 0', () => {
    const delay = computeBackoff(0, 1000, 300_000, 0)
    expect(delay).toBe(1000)
  })

  it('increases exponentially', () => {
    const d0 = computeBackoff(0, 1000, 300_000, 0)
    const d1 = computeBackoff(1, 1000, 300_000, 0)
    const d2 = computeBackoff(2, 1000, 300_000, 0)
    expect(d1).toBeGreaterThan(d0)
    expect(d2).toBeGreaterThan(d1)
  })

  it('caps at maxMs', () => {
    const delay = computeBackoff(20, 1000, 5000, 0)
    expect(delay).toBe(5000)
  })

  it('is never negative', () => {
    for (let i = 0; i < 10; i++) {
      const delay = computeBackoff(i, 1000, 300_000, 0.5)
      expect(delay).toBeGreaterThanOrEqual(0)
    }
  })
})

describe('attemptDelivery', () => {
  const HOOK = 'https://example.com/hook'

  it('succeeds on a 2xx response', async () => {
    const result = await attemptDelivery(
      HOOK,
      '{"test":true}',
      'sha256=abc',
      5000,
      3,
      undefined,
      reply(200),
    )

    expect(result.success).toBe(true)
    expect(result.responseStatus).toBe(200)
  })

  it('posts a Teams card, not the signed JSON, to a Teams destination', async () => {
    const seen: Array<{ url: string; body: string }> = []

    const body = channelBody('teams', {
      schemaVersion: '1',
      eventType: 'pipeline.run.completed',
      eventId: 'event-1',
      workspaceId: 'ws-1',
      runId: 'run-1',
      definitionVersionId: 'dv-1',
      result: { rowCount: 3, outputLabel: 'Turbidity results' },
    })

    const result = await attemptDelivery(
      HOOK,
      body,
      'sha256=abc',
      5000,
      3,
      undefined,
      async (url, init) => {
        seen.push({ url, body: z.string().parse(init.body) })

        return new Response('1', { status: 200 })
      },
    )

    expect(result.success).toBe(true)
    expect(seen[0].url).toBe(HOOK)
    const card = JSON.parse(seen[0].body)
    expect(card['@type']).toBe('MessageCard')
    expect(seen[0].body).toContain('run-1')
  })

  it('fails on a non-2xx response', async () => {
    const result = await attemptDelivery(
      HOOK,
      '{"test":true}',
      'sha256=abc',
      5000,
      3,
      undefined,
      reply(500),
    )

    expect(result.success).toBe(false)
    expect(result.responseStatus).toBe(500)
    expect(result.errorCode).toBe('http_error')
  })

  it('fails on an unreachable URL', async () => {
    const result = await attemptDelivery(
      HOOK,
      '{"test":true}',
      'sha256=abc',
      5000,
      3,
      undefined,
      async () => {
        throw new TypeError('fetch failed')
      },
    )

    expect(result.success).toBe(false)
    expect(result.errorCode).toBe('delivery_error')
  })

  it('times out on a slow endpoint', async () => {
    const result = await attemptDelivery(
      HOOK,
      '{"test":true}',
      'sha256=abc',
      1000,
      3,
      undefined,
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () =>
            reject(
              new DOMException('The operation was aborted.', 'AbortError'),
            ),
          )
        }),
    )

    expect(result.success).toBe(false)
    expect(result.errorCode).toBe('timeout')
  })
})

describe('rotateSealedWebhookSecret', () => {
  it('stores a sealed secret and returns the raw one', async () => {
    process.env.BETTER_AUTH_SECRET ??= 'test-master-secret-test-master-secret'
    const calls: unknown[][] = []

    const client = {
      query: async (_sql: string, params: unknown[]) => {
        calls.push(params)

        return { rows: [] }
      },
    }

    const { signingSecret } = await rotateSealedWebhookSecret(
      client,
      'w-1',
      's-1',
    )

    const stored = String(calls[0][2])

    expect(stored.startsWith('v1.')).toBe(true)
    expect(stored).not.toContain(signingSecret)
    expect(signingSecret).toMatch(/^[0-9a-f]{64}$/)

    expect(
      openSecret(
        stored,
        deriveWebhookSecretKey(process.env.BETTER_AUTH_SECRET),
      ),
    ).toBe(signingSecret)
  })
})
