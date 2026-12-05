import { lookup as dnsLookup } from 'node:dns/promises'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { BlockList, isIP } from 'node:net'

import { z } from 'zod'

const PRIVATE_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata.goog',
])

const METADATA_HOSTNAMES = new Set([
  'metadata.google.internal',
  'metadata.goog',
])

const blocked = new BlockList()

for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const)
  blocked.addSubnet(address, prefix, 'ipv4')

blocked.addSubnet('2001:db8::', 32, 'ipv6')

const globalV6 = new BlockList()

globalV6.addSubnet('2000::', 3, 'ipv6')

function unbracket(host: string): string {
  return host
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
}

export function isPublicIpAddress(address: string): boolean {
  const normalized = unbracket(address)

  if (isIP(normalized) === 4) return !blocked.check(normalized, 'ipv4')

  if (isIP(normalized) === 6) {
    return (
      globalV6.check(normalized, 'ipv6') && !blocked.check(normalized, 'ipv6')
    )
  }

  return false
}

/** Cloud metadata endpoints, refused even when private hosts are allowed. */
export function isCloudMetadataHost(host: string): boolean {
  const normalized = unbracket(host)

  if (METADATA_HOSTNAMES.has(normalized)) return true

  if (isIP(normalized) === 4) return normalized.startsWith('169.254.')

  if (isIP(normalized) === 6) {
    return (
      normalized === 'fd00:ec2::254' ||
      normalized.startsWith('fe80:') ||
      /^::ffff:(169\.254\.|a9fe:)/.test(normalized)
    )
  }

  return false
}

export function isPrivateHostname(host: string): boolean {
  const normalized = unbracket(host)

  if (PRIVATE_HOSTNAMES.has(normalized) || normalized.endsWith('.localhost')) {
    return true
  }

  return isIP(normalized) !== 0 && !isPublicIpAddress(normalized)
}

export function allowPrivateHosts(): boolean {
  const configured = process.env['CONNECTOR_ALLOW_PRIVATE_HOSTS']

  if (configured === 'true') return true

  if (configured === 'false') return false

  const envName = process.env['SHEETBASE_ENV'] ?? process.env['NODE_ENV']

  return envName !== 'production' && envName !== 'staging'
}

function allowlist(): string[] {
  return (process.env['CONNECTOR_HOST_ALLOWLIST'] ?? '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean)
}

function hostAllowedByAllowlist(host: string): boolean {
  const entries = allowlist()

  if (entries.length === 0) return true
  const normalized = host.toLowerCase().replace(/^\[|\]$/g, '')

  return entries.some((entry) => {
    if (entry.startsWith('*.')) {
      const suffix = entry.slice(1)

      return normalized.endsWith(suffix)
    }

    return normalized === entry
  })
}

export class ConnectorEndpointError extends Error {
  readonly code = 'invalid_destination'
  constructor(message: string) {
    super(message)
    this.name = 'ConnectorEndpointError'
  }
}

function checkHost(host: string, what: string): void {
  if (!host || host.includes('/') || host.includes('\\')) {
    throw new ConnectorEndpointError(`${what} is malformed.`)
  }

  if (!hostAllowedByAllowlist(host)) {
    throw new ConnectorEndpointError(
      `${what} is not on this deployment's connector host allowlist.`,
    )
  }

  if (!allowPrivateHosts() && isPrivateHostname(host)) {
    throw new ConnectorEndpointError(
      `${what} is a private address and this deployment refuses private connector destinations.`,
    )
  }
}

export function validateConnectorEndpointUrl(raw: string): URL {
  let url: URL

  try {
    url = new URL(raw)
  } catch {
    throw new ConnectorEndpointError('The endpoint URL is malformed.')
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ConnectorEndpointError(
      'Only http(s) endpoint URLs are supported for connectors.',
    )
  }

  if (url.username || url.password) {
    throw new ConnectorEndpointError(
      'Endpoint URLs must not embed credentials; store them as connector secrets.',
    )
  }

  if (!url.hostname) {
    throw new ConnectorEndpointError('The endpoint URL has no host.')
  }

  checkHost(url.hostname, 'The endpoint host')

  return url
}

export function validateConnectorHost(host: string, port: number): void {
  const bracketed = host.startsWith('[') && host.endsWith(']')

  if (
    bracketed
      ? isIP(host.slice(1, -1)) !== 6
      : !/^[._a-zA-Z0-9-]+(\.[._a-zA-Z0-9-]+)*$/.test(host) &&
        !/^[0-9a-fA-F:.]+$/.test(host)
  ) {
    throw new ConnectorEndpointError('The database host is malformed.')
  }

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ConnectorEndpointError('The database port is malformed.')
  }

  checkHost(unbracket(host), 'The database host')
}

export type HostLookup = (
  hostname: string,
  options: { all: true; verbatim: true },
) => Promise<Array<{ address: string; family: number }>>

export interface ResolveSafeOutboundHostOptions {
  allowPrivate?: boolean
  lookup?: HostLookup
}

/**
 * Resolves a hostname once and returns the address that must be connected
 * to, so a later DNS answer cannot redirect the request (DNS rebinding).
 */
export async function resolveSafeOutboundHost(
  host: string,
  options: ResolveSafeOutboundHostOptions = {},
): Promise<{ address: string; family: number }> {
  const allowPrivate = options.allowPrivate ?? allowPrivateHosts()

  const lookup: HostLookup =
    options.lookup ?? ((name, lookupOptions) => dnsLookup(name, lookupOptions))

  const hostname = unbracket(host)

  if (!hostname) {
    throw new ConnectorEndpointError('The destination host is malformed.')
  }

  if (isCloudMetadataHost(hostname)) {
    throw new ConnectorEndpointError(
      'The destination is a cloud metadata address and is never allowed.',
    )
  }

  if (!allowPrivate && isPrivateHostname(hostname)) {
    throw new ConnectorEndpointError(
      'The destination is a private address and this deployment refuses private destinations.',
    )
  }

  const literal = isIP(hostname)

  if (literal !== 0) return { address: hostname, family: literal }

  const addresses = await lookup(hostname, { all: true, verbatim: true })

  if (addresses.length === 0) {
    throw new ConnectorEndpointError('The destination host did not resolve.')
  }

  for (const { address } of addresses) {
    if (isCloudMetadataHost(address)) {
      throw new ConnectorEndpointError(
        'The destination resolves to a cloud metadata address.',
      )
    }

    if (!allowPrivate && !isPublicIpAddress(address)) {
      throw new ConnectorEndpointError(
        'The destination resolves to a private address and this deployment refuses private destinations.',
      )
    }
  }

  return addresses[0]
}

export interface SafeOutboundFetchInit {
  method?: string
  headers?: HeadersInit
  body?: string | Uint8Array | Buffer | FormData | null
  signal?: AbortSignal | null
  requireHttps?: boolean
  allowPrivate?: boolean
  enforceAllowlist?: boolean
  maxResponseBytes?: number
  lookup?: HostLookup
}

const DEFAULT_MAX_RESPONSE_BYTES = 4 * 1024 * 1024

async function encodeBody(
  body: SafeOutboundFetchInit['body'],
  headers: Headers,
): Promise<Buffer | undefined> {
  if (body instanceof FormData) {
    const encoded = new Response(body)
    const contentType = encoded.headers.get('content-type')

    if (contentType && !headers.has('content-type')) {
      headers.set('content-type', contentType)
    }

    return Buffer.from(await encoded.arrayBuffer())
  }

  const text = z.string().safeParse(body)

  if (text.success) return Buffer.from(text.data, 'utf8')

  if (body instanceof Uint8Array) {
    return Buffer.from(body.buffer, body.byteOffset, body.byteLength)
  }

  return undefined
}

/**
 * Outbound HTTP(S) request with a pre-validated, pinned destination address.
 * Redirects are never followed; 3xx answers are rejected.
 */
export async function safeOutboundFetch(
  url: string,
  init: SafeOutboundFetchInit = {},
): Promise<Response> {
  let target: URL

  try {
    target = new URL(url)
  } catch {
    throw new ConnectorEndpointError('The destination URL is malformed.')
  }

  const protocolAllowed = init.requireHttps
    ? target.protocol === 'https:'
    : target.protocol === 'https:' || target.protocol === 'http:'

  if (!protocolAllowed) {
    throw new ConnectorEndpointError(
      init.requireHttps
        ? 'Only https destinations are supported.'
        : 'Only http(s) destinations are supported.',
    )
  }

  if (target.username || target.password) {
    throw new ConnectorEndpointError(
      'Destination URLs must not embed credentials.',
    )
  }

  if (!target.hostname) {
    throw new ConnectorEndpointError('The destination URL has no host.')
  }

  if (
    (init.enforceAllowlist ?? true) &&
    !hostAllowedByAllowlist(target.hostname)
  ) {
    throw new ConnectorEndpointError(
      "The destination host is not on this deployment's connector host allowlist.",
    )
  }

  const resolved = await resolveSafeOutboundHost(target.hostname, {
    allowPrivate: init.allowPrivate ?? allowPrivateHosts(),
    lookup: init.lookup,
  })

  const headers = new Headers(init.headers)
  const payload = await encodeBody(init.body, headers)
  const limit = init.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES
  const send = target.protocol === 'https:' ? httpsRequest : httpRequest

  return new Promise<Response>((resolve, reject) => {
    const req = send(
      target,
      {
        method: init.method ?? 'GET',
        headers: Object.fromEntries(headers),
        agent: false,
        signal: init.signal ?? undefined,
        lookup: (_hostname, options, callback) => {
          if (options.all) callback(null, [resolved])
          else callback(null, resolved.address, resolved.family)
        },
      },
      (res) => {
        const status = res.statusCode ?? 502

        if (status >= 300 && status < 400) {
          res.resume()
          req.destroy()
          reject(
            new ConnectorEndpointError('Outbound redirects are not followed.'),
          )

          return
        }

        const chunks: Buffer[] = []
        let size = 0
        let exceeded = false

        res.on('data', (chunk: Buffer) => {
          size += chunk.length

          if (size > limit) {
            exceeded = true

            const failure = new ConnectorEndpointError(
              `The response exceeds ${limit} bytes.`,
            )

            req.destroy(failure)
            reject(failure)

            return
          }

          chunks.push(chunk)
        })
        res.on('error', reject)
        res.on('end', () => {
          if (exceeded) return

          const responseHeaders = new Headers()

          for (const [key, value] of Object.entries(res.headers)) {
            if (value === undefined) continue

            responseHeaders.set(
              key,
              Array.isArray(value) ? value.join(', ') : value,
            )
          }

          resolve(
            new Response(
              [204, 205, 304].includes(status) ? null : Buffer.concat(chunks),
              { status, headers: responseHeaders },
            ),
          )
        })
      },
    )

    req.on('error', reject)
    req.end(payload)
  })
}
