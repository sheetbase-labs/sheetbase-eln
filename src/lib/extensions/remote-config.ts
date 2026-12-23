import { z } from 'zod'

import type { ExtensionValue } from './points'

/**
 * A plugin whose logic runs at an address outside Sheetbase instead of in the
 * sandboxed Python runner. The declarations (operations, hooks, screens ...) are
 * the same as for any plugin; only where the function runs differs.
 */
export interface PluginRemoteDeclaration {
  url: string
}

export const REMOTE_PROTOCOL = 1

/** What one call to an address may take before it counts as failed. */
export const REMOTE_DEFAULT_TIMEOUT_SECONDS = 30

/** After this many failures in a row the address is skipped for a while. */
export const REMOTE_BREAKER_FAILURES = 3
export const REMOTE_BREAKER_SECONDS = 30

/** How far a request's timestamp may be from the receiver's clock. */
export const REMOTE_SIGNATURE_WINDOW_SECONDS = 300

export const REMOTE_HEADERS = {
  protocol: 'x-sheetbase-protocol',
  timestamp: 'x-sheetbase-timestamp',
  nonce: 'x-sheetbase-nonce',
  signature: 'x-sheetbase-signature',
  plugin: 'x-sheetbase-plugin',
  workspace: 'x-sheetbase-workspace',
} as const

const PRIVATE_NAME = /(^|\.)(localhost|local|internal|lan|home\.arpa)$/i

const PRIVATE_V4 =
  /^(?:127\.|10\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.)/

/** A host that is plausibly on a private network (a plain http address is fine there). */
export function looksPrivateHost(host: string): boolean {
  const name = host
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')

  if (PRIVATE_NAME.test(name) || PRIVATE_V4.test(name)) return true

  if (name === '::1' || name === '::') return true

  if (/^f[cd][0-9a-f]{2}:/.test(name) || name.startsWith('fe80:')) return true

  return !name.includes('.') && !name.includes(':')
}

export function remoteAddressProblem(address: string): string | null {
  if (address.length > 500) return 'an address must be at most 500 characters'
  let url: URL

  try {
    url = new URL(address.trim())
  } catch {
    return `${address.slice(0, 60)} is not a web address (write it like https://tools.example.org/sheetbase)`
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:')
    return 'an address starts with https:// (or http:// on a private network)'

  if (url.protocol === 'http:' && !looksPrivateHost(url.hostname))
    return 'an address on the internet has to start with https://; plain http:// is only for a private network'

  if (url.username || url.password)
    return 'an address cannot carry a user name or password; Sheetbase signs each request instead'

  if (url.search || url.hash)
    return 'an address has no ? or # part; put the route in the path'

  return null
}

/** The address as the app stores and sends to it: no trailing slash. */
export function normaliseRemoteAddress(value: string): string {
  return new URL(value.trim()).href.replace(/\/+$/, '')
}

const readableDeclaration = z.looseObject({ url: z.unknown().optional() })
const knownDeclaration = z.strictObject({ url: z.unknown().optional() })

export function parseRemoteDeclaration(
  value: ExtensionValue,
  where = 'remote',
) {
  const errors: string[] = []
  let out: PluginRemoteDeclaration | undefined

  if (value === undefined || value === null) return { value: out, errors }
  const read = readableDeclaration.safeParse(value)

  if (!read.success)
    return { value: out, errors: [`${where} must be an object`] }

  const known = knownDeclaration.safeParse(value)

  if (!known.success)
    for (const issue of known.error.issues)
      if (issue.code === 'unrecognized_keys')
        for (const key of issue.keys)
          errors.push(`unknown key in ${where}: ${key}`)

  if (read.data.url === undefined) {
    errors.push(`${where}.url is required`)

    return { value: out, errors }
  }

  const url = z.string().safeParse(read.data.url)

  if (!url.success) {
    errors.push(`${where}.url: an address must be written as text`)

    return { value: out, errors }
  }

  const problem = remoteAddressProblem(url.data)

  if (problem) errors.push(`${where}.url: ${problem}`)
  else out = { url: normaliseRemoteAddress(url.data) }

  return { value: out, errors }
}
