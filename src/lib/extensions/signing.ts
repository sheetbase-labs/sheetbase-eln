import { createHash, createPublicKey, verify } from 'node:crypto'

import { z } from 'zod'

import { hashPluginFiles } from './package'

export const PLUGIN_SIGNATURE_FILE = 'plugin.sig'

const SIGNATURE_FORMAT = 'sheetbase-plugin-signature/1'

// The raw 32-byte Ed25519 key is wrapped in this fixed header to read it.
const SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex')

export interface TrustedSigner {
  /** First 16 hex digits of the SHA-256 of the public key. */
  keyId: string
  name: string
  /** The raw Ed25519 public key, base64. */
  publicKey: string
}

export type PluginTrust =
  | { state: 'unsigned' }
  | { state: 'verified'; signer: string; keyId: string }
  | {
      state: 'refused'
      reason: 'changed' | 'unknown-key' | 'bad-signature' | 'unreadable'
      message: string
      keyId: string | null
    }

export const keyIdOf = (publicKey: string): string =>
  createHash('sha256')
    .update(Buffer.from(publicKey, 'base64'))
    .digest('hex')
    .slice(0, 16)

/** What a signer signs: the file hash, with a label so it can't be reused. */
export const signedMessage = (sha256: string): Buffer =>
  Buffer.from(`sheetbase-plugin/1\n${sha256}`, 'utf8')

/** The hash that is signed: every file except the signature itself. */
export function signedHashOf(files: Record<string, string>): Promise<string> {
  const { [PLUGIN_SIGNATURE_FILE]: _signature, ...rest } = files

  return hashPluginFiles(rest)
}

const signatureSchema = z.object({
  format: z.literal(SIGNATURE_FORMAT),
  keyId: z.string(),
  sha256: z.string(),
  signature: z.string(),
})

function parseSignature(text: string): z.infer<typeof signatureSchema> | null {
  try {
    const parsed = signatureSchema.safeParse(JSON.parse(text))

    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

export function formatSignature(input: {
  keyId: string
  sha256: string
  signature: string
}): string {
  return `${JSON.stringify({ format: SIGNATURE_FORMAT, ...input }, null, 2)}\n`
}

export async function checkPluginSignature(
  files: Record<string, string>,
  trusted: readonly TrustedSigner[],
): Promise<PluginTrust> {
  if (!(PLUGIN_SIGNATURE_FILE in files)) return { state: 'unsigned' }
  const sig = parseSignature(files[PLUGIN_SIGNATURE_FILE])

  if (!sig)
    return {
      state: 'refused',
      reason: 'unreadable',
      keyId: null,
      message: 'The signature file in this plugin can’t be read.',
    }
  const signer = trusted.find((candidate) => candidate.keyId === sig.keyId)

  if (!signer)
    return {
      state: 'refused',
      reason: 'unknown-key',
      keyId: sig.keyId,
      message: `This plugin is signed with a key (${sig.keyId}) that this install doesn’t trust.`,
    }

  let valid = false

  try {
    const key = createPublicKey({
      key: Buffer.concat([
        SPKI_PREFIX,
        Buffer.from(signer.publicKey, 'base64'),
      ]),
      format: 'der',
      type: 'spki',
    })

    valid = verify(
      null,
      signedMessage(sig.sha256),
      key,
      Buffer.from(sig.signature, 'base64'),
    )
  } catch {
    valid = false
  }

  if (!valid)
    return {
      state: 'refused',
      reason: 'bad-signature',
      keyId: sig.keyId,
      message: `The signature doesn’t match the key of ${signer.name}. The plugin was not signed by them.`,
    }

  if ((await signedHashOf(files)) !== sig.sha256)
    return {
      state: 'refused',
      reason: 'changed',
      keyId: sig.keyId,
      message: `${signer.name} signed this plugin, but its files have changed since.`,
    }

  return { state: 'verified', signer: signer.name, keyId: sig.keyId }
}
