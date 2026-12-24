// @vitest-environment node
import { generateKeyPairSync } from 'node:crypto'

import { describe, expect, it, vi } from 'vitest'

import { createDataClient } from '../data-client'

vi.hoisted(() => {
  process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test'
  process.env.FORMULA_DATABASE_URL =
    'postgresql://test:test@localhost:5432/test'
  process.env.BETTER_AUTH_SECRET = 'test-secret-at-least-thirty-two-characters'
  process.env.PGRST_JWT_SECRET = 'test-jwt-secret-at-least-thirty-two-chars'
  process.env.POSTGREST_URL = 'http://postgrest.test'
})

const { installedTrustOf, signersFor } = await import('./trust.server')
const { checkPluginSignature, keyIdOf } = await import('./signing')

const rawKey = () =>
  generateKeyPairSync('ed25519')
    .publicKey.export({ format: 'der', type: 'spki' })
    .subarray(-32)
    .toString('base64')

const clientWith = (keys: unknown[]) =>
  createDataClient(async () => Response.json(keys))

describe('who this lab trusts', () => {
  it('adds the lab’s own keys to the ones that ship with the install', async () => {
    const publicKey = rawKey()

    const { signers, views } = await signersFor(
      clientWith([
        {
          keyId: keyIdOf(publicKey),
          name: 'Acme Labs',
          publicKey,
          addedAt: '2026-12-24T09:00:00Z',
        },
      ]),
    )

    expect(signers.map((s) => s.name)).toContain('Acme Labs')

    expect(views.find((v) => v.name === 'Acme Labs')).toMatchObject({
      source: 'lab',
      addedAt: '2026-12-24T09:00:00Z',
    })
  })
})

describe('what an installed plugin’s signature comes to', () => {
  const files = { 'plugin.json': '{}' }

  it('marks a plugin whose signer was removed, and keeps it usable', async () => {
    const signature = JSON.stringify({
      format: 'sheetbase-plugin-signature/1',
      keyId: 'aaaaaaaaaaaaaaaa',
      sha256: 'x',
      signature: 'x',
    })

    const trust = installedTrustOf(
      await checkPluginSignature({ ...files, 'plugin.sig': signature }, []),
    )

    expect(trust).toMatchObject({
      state: 'key-not-trusted',
      keyId: 'aaaaaaaaaaaaaaaa',
    })
    expect(JSON.stringify(trust)).toContain('still on')
  })

  it('leaves an unsigned plugin as unsigned and reads a bad signature file as invalid', async () => {
    expect(installedTrustOf(await checkPluginSignature(files, []))).toEqual({
      state: 'unsigned',
    })

    expect(
      installedTrustOf(
        await checkPluginSignature({ ...files, 'plugin.sig': 'nope' }, []),
      ).state,
    ).toBe('invalid')
  })
})
