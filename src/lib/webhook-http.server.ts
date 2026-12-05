import { lookup as dnsLookup } from 'node:dns/promises'
import { BlockList, isIP } from 'node:net'
import type { IncomingMessage } from 'node:http'
import { request } from 'node:https'
import type { RequestOptions } from 'node:https'

import { z } from 'zod'

const requestBodySchema = z.string()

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

const globalV6 = new BlockList()

globalV6.addSubnet('2000::', 3, 'ipv6')

blocked.addSubnet('2001:db8::', 32, 'ipv6')

export function isPublicWebhookAddress(address: string): boolean {
  if (isIP(address) === 4) return !blocked.check(address, 'ipv4')

  if (isIP(address) === 6)
    return globalV6.check(address, 'ipv6') && !blocked.check(address, 'ipv6')

  return false
}

type HostLookup = (
  hostname: string,
  options: { all: true; verbatim: true },
) => Promise<Array<{ address: string; family: number }>>

export async function resolveWebhookHost(
  host: string,
  lookup: HostLookup = dnsLookup,
) {
  const hostname = host.replace(/^\[|\]$/g, '')

  const addresses = isIP(hostname)
    ? [{ address: hostname, family: isIP(hostname) }]
    : await lookup(hostname, { all: true, verbatim: true })

  if (
    !addresses.length ||
    addresses.some(({ address }) => !isPublicWebhookAddress(address))
  ) {
    throw new Error('Webhook destination resolves to a non-public address.')
  }

  return addresses[0]
}

const MAX_RESPONSE_BYTES = 10_000

interface WebhookClientRequest {
  on: (event: 'error', listener: (error: Error) => void) => void
  end: (body: string) => void
  destroy: () => void
}

type WebhookRequest = (
  url: URL,
  options: RequestOptions,
  onResponse: (res: IncomingMessage) => void,
) => WebhookClientRequest

export async function safeWebhookFetch(
  url: string,
  init: RequestInit,
  send: WebhookRequest = request,
): Promise<Response> {
  const target = new URL(url)

  if (target.protocol !== 'https:' || target.username || target.password)
    throw new Error('Invalid webhook URL.')
  const address = await resolveWebhookHost(target.hostname)

  return new Promise((resolve, reject) => {
    let settled = false

    const fail = (error: Error) => {
      if (settled) return
      settled = true
      reject(error)
    }

    const req = send(
      target,
      {
        method: 'POST',
        headers: Object.fromEntries(new Headers(init.headers)),
        agent: false,
        signal: init.signal ?? undefined,
        lookup: (_hostname, options, callback) => {
          if (options.all) callback(null, [address])
          else callback(null, address.address, address.family)
        },
      },
      (res) => {
        const chunks: Buffer[] = []
        let size = 0

        const finish = () => {
          if (settled) return
          settled = true
          const headers = new Headers()

          for (const [key, value] of Object.entries(res.headers)) {
            if (Array.isArray(value) || value === undefined) continue

            headers.set(key, value)
          }

          const status = res.statusCode ?? 502
          resolve(
            new Response(
              [204, 205, 304].includes(status)
                ? null
                : Buffer.concat(chunks).toString('utf8'),
              { status, headers },
            ),
          )
        }

        res.on('data', (chunk: Buffer) => {
          if (settled) return

          if (size + chunk.length > MAX_RESPONSE_BYTES) {
            const remaining = MAX_RESPONSE_BYTES - size

            if (remaining > 0) chunks.push(chunk.subarray(0, remaining))
            size = MAX_RESPONSE_BYTES
            finish()
            req.destroy()

            return
          }

          chunks.push(chunk)
          size += chunk.length
        })
        res.on('error', fail)
        res.on('end', finish)
      },
    )

    req.on('error', fail)

    const body = requestBodySchema.safeParse(init.body)
    req.end(body.success ? body.data : '')
  })
}
