import { z } from 'zod'

import type { DataClient } from '../data-client'
import { listCatalogue } from './catalogue.server'
import type { CatalogueEntry } from './catalogue.server'
import { listExtensions } from './client'
import { checkPluginSignature } from './signing'
import type { PluginTrust, TrustedSigner } from './signing'
import { trustedSigners } from './trusted-signers.server'

export interface SignerView {
  keyId: string
  name: string
  /** `app` keys ship with the install and can't be removed here. `lab` keys were added by an administrator. */
  source: 'app' | 'lab'
  addedAt: string | null
}

/**
 * What an installed plugin's signature comes to now, against the signers
 * trusted today. A plugin whose signer was removed keeps running: it is
 * marked, not switched off.
 */
export type InstalledTrust =
  | { state: 'unsigned' }
  | { state: 'verified'; signer: string; keyId: string }
  | { state: 'key-not-trusted'; keyId: string; message: string }
  | { state: 'changed'; keyId: string; message: string }
  | { state: 'invalid'; message: string }

export interface InstalledPluginTrust {
  key: string
  name: string
  version: string
  trust: InstalledTrust
}

const labKeySchema = z.array(
  z.object({
    keyId: z.string(),
    name: z.string(),
    publicKey: z.string(),
    addedAt: z.string(),
  }),
)

export async function labTrustedKeys(
  client: DataClient,
): Promise<{ signers: TrustedSigner[]; addedAt: Map<string, string> }> {
  const rows = labKeySchema.parse(
    await client.rpc('list_plugin_trusted_keys', {}),
  )

  return {
    signers: rows.map((row) => ({
      keyId: row.keyId,
      name: row.name,
      publicKey: row.publicKey,
    })),
    addedAt: new Map(rows.map((row) => [row.keyId, row.addedAt])),
  }
}

/** Every signer this workspace trusts: the install's own, then the lab's. */
export async function signersFor(client: DataClient): Promise<{
  signers: TrustedSigner[]
  views: SignerView[]
}> {
  const app = trustedSigners()
  const lab = await labTrustedKeys(client)
  const appIds = new Set(app.map((signer) => signer.keyId))

  const labOnly = lab.signers.filter((signer) => !appIds.has(signer.keyId))

  return {
    signers: [...app, ...labOnly],
    views: [
      ...app.map((signer) => ({
        keyId: signer.keyId,
        name: signer.name,
        source: 'app' as const,
        addedAt: null,
      })),
      ...labOnly.map((signer) => ({
        keyId: signer.keyId,
        name: signer.name,
        source: 'lab' as const,
        addedAt: lab.addedAt.get(signer.keyId) ?? null,
      })),
    ],
  }
}

export function installedTrustOf(trust: PluginTrust): InstalledTrust {
  if (trust.state === 'unsigned') return trust

  if (trust.state === 'verified') return trust

  if (trust.reason === 'unknown-key' && trust.keyId)
    return {
      state: 'key-not-trusted',
      keyId: trust.keyId,
      message: `Signed with key ${trust.keyId}, which this lab doesn’t trust. The plugin is still on.`,
    }

  if (trust.reason === 'changed' && trust.keyId)
    return { state: 'changed', keyId: trust.keyId, message: trust.message }

  return { state: 'invalid', message: trust.message }
}

export async function installedPluginTrust(
  client: DataClient,
  workspaceId: string,
  signers: readonly TrustedSigner[],
): Promise<InstalledPluginTrust[]> {
  const [{ db }, { extensionPackages }, { eq }] = await Promise.all([
    import('#/db/client.server'),
    import('#/db/schema'),
    import('drizzle-orm'),
  ])

  const [installs, stored] = await Promise.all([
    listExtensions(client),
    db
      .select({
        extensionId: extensionPackages.extensionId,
        files: extensionPackages.files,
      })
      .from(extensionPackages)
      .where(eq(extensionPackages.workspaceId, workspaceId)),
  ])

  const filesOf = new Map(
    stored.map((row) => [
      row.extensionId,
      z.record(z.string(), z.string()).parse(row.files),
    ]),
  )

  return Promise.all(
    installs.map(async (install) => ({
      key: install.key,
      name: install.name,
      version: install.version,
      trust: installedTrustOf(
        await checkPluginSignature(filesOf.get(install.id) ?? {}, signers),
      ),
    })),
  )
}

export interface PluginTrustReport {
  signers: SignerView[]
  installed: InstalledPluginTrust[]
  catalogue: CatalogueEntry[]
}

/** Everything about who signed what, for the API, MCP and the assistant. Changes nothing. */
export async function pluginTrustReport(
  client: DataClient,
  workspaceId: string,
): Promise<PluginTrustReport> {
  const { signers, views } = await signersFor(client)

  return {
    signers: views,
    installed: await installedPluginTrust(client, workspaceId, signers),
    catalogue: await listCatalogue(client, undefined, undefined, signers),
  }
}
