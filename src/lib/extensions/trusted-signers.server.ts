import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { z } from 'zod'

import { keyIdOf } from './signing'
import type { TrustedSigner } from './signing'

const listSchema = z.array(
  z.object({ name: z.string().min(1), publicKey: z.string().min(1) }),
)

/** Keys shipped in plugins/trusted-keys.json, plus SHEETBASE_PLUGIN_TRUSTED_KEYS (same JSON). */
export function trustedSigners(
  directory: string = resolve(process.env.SHEETBASE_PLUGINS_DIR ?? 'plugins'),
  extra: string | undefined = process.env.SHEETBASE_PLUGIN_TRUSTED_KEYS,
): TrustedSigner[] {
  const sources: string[] = []

  try {
    sources.push(readFileSync(join(directory, 'trusted-keys.json'), 'utf8'))
  } catch {
    // No list shipped: nothing is trusted.
  }

  if (extra) sources.push(extra)

  return sources.flatMap((text) => {
    try {
      return listSchema
        .parse(JSON.parse(text))
        .map((entry) => ({ ...entry, keyId: keyIdOf(entry.publicKey) }))
    } catch {
      return []
    }
  })
}
