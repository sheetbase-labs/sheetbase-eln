import { z } from 'zod'

import { createDataClient } from '../data-client'

export const pluginTrustQueryKey = ['plugin-trust'] as const

export const installedTrustSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('unsigned') }),
  z.object({
    state: z.literal('verified'),
    signer: z.string(),
    keyId: z.string(),
  }),
  z.object({
    state: z.literal('key-not-trusted'),
    keyId: z.string(),
    message: z.string(),
  }),
  z.object({
    state: z.literal('changed'),
    keyId: z.string(),
    message: z.string(),
  }),
  z.object({ state: z.literal('invalid'), message: z.string() }),
])

export type InstalledTrustView = z.infer<typeof installedTrustSchema>

const signerSchema = z.object({
  keyId: z.string(),
  name: z.string(),
  source: z.enum(['app', 'lab']),
  addedAt: z.string().nullable(),
})

export type SignerRow = z.infer<typeof signerSchema>

const trustSchema = z.object({
  signers: z.array(signerSchema),
  installed: z.array(
    z.object({ key: z.string(), trust: installedTrustSchema }),
  ),
})

export async function loadPluginTrust() {
  const response = await fetch('/api/plugins/trust')

  if (!response.ok) throw new Error('plugin trust')

  return trustSchema.parse(await response.json())
}

const client = createDataClient()

export async function addTrustedKey(name: string, publicKey: string) {
  await client.rpc('add_plugin_trusted_key', {
    p_name: name,
    p_public_key: publicKey,
  })
}

export async function removeTrustedKey(keyId: string) {
  await client.rpc('remove_plugin_trusted_key', { p_key_id: keyId })
}
