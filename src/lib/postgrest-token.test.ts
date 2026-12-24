// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { jwtVerify } from 'jose'

import { ISSUED_AT_SKEW_SECONDS, mintPostgrestToken } from './postgrest-token'

const SECRET = 'test-secret-with-at-least-thirty-two-characters-in-it'

async function decode(token: string) {
  const { payload } = await jwtVerify(token, new TextEncoder().encode(SECRET))

  return payload
}

describe('mintPostgrestToken', () => {
  it('mints a short-lived JWT with the minimal claim set', async () => {
    const token = await mintPostgrestToken(SECRET, {
      userId: 'user-1',
      workspaceId: 'ws-1',
      sessionId: 'sess-1',
    })

    const claims = await decode(token)
    expect(claims.sub).toBe('user-1')
    expect(claims.workspace_id).toBe('ws-1')
    expect(claims.session_id).toBe('sess-1')
    expect(claims.role).toBe('authenticated')

    expect(claims.client_id).toBeUndefined()
    expect(claims.iat).toBeTypeOf('number')
    expect(claims.exp).toBeTypeOf('number')
  })

  it('says it was issued a little before now, and still expires ttl seconds from now', async () => {
    const before = Math.floor(Date.now() / 1000)

    const claims = await decode(
      await mintPostgrestToken(SECRET, {
        userId: 'u',
        workspaceId: 'w',
        sessionId: 's',
        ttlSeconds: 120,
      }),
    )

    expect(claims.iat).toBeLessThanOrEqual(before - ISSUED_AT_SKEW_SECONDS + 1)
    expect(claims.exp).toBeGreaterThanOrEqual(before + 120)
    expect(claims.exp).toBeLessThanOrEqual(before + 122)
  })

  it('includes client_id when provided (LIVE-003)', async () => {
    const token = await mintPostgrestToken(SECRET, {
      userId: 'user-1',
      workspaceId: 'ws-1',
      sessionId: 'sess-1',
      clientId: 'tab-abc',
    })

    const claims = await decode(token)
    expect(claims.client_id).toBe('tab-abc')
  })

  it('omits client_id when null or empty', async () => {
    const a = await decode(
      await mintPostgrestToken(SECRET, {
        userId: 'u',
        workspaceId: 'w',
        sessionId: 's',
        clientId: null,
      }),
    )

    expect(a.client_id).toBeUndefined()

    const b = await decode(
      await mintPostgrestToken(SECRET, {
        userId: 'u',
        workspaceId: 'w',
        sessionId: 's',
        clientId: '',
      }),
    )

    expect(b.client_id).toBeUndefined()
  })
})

describe('mintPostgrestToken signing key', () => {
  it('signs with the secret it is given, not a previously cached one', async () => {
    const other = 'another-secret-with-at-least-thirty-two-characters'
    const input = { userId: 'u', workspaceId: 'w', sessionId: 's' }
    await mintPostgrestToken(SECRET, input)
    const token = await mintPostgrestToken(other, input)
    await expect(
      jwtVerify(token, new TextEncoder().encode(other)),
    ).resolves.toBeDefined()
    await expect(decode(token)).rejects.toThrow()

    await expect(
      decode(await mintPostgrestToken(SECRET, input)),
    ).resolves.toMatchObject({ sub: 'u' })
  })
})
