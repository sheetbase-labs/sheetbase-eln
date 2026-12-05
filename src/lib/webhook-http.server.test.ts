// @vitest-environment node
import { EventEmitter } from 'node:events'
import type { IncomingMessage } from 'node:http'
import type { RequestOptions } from 'node:https'
import { describe, expect, it, vi } from 'vitest'
import {
  isPublicWebhookAddress,
  resolveWebhookHost,
  safeWebhookFetch,
} from './webhook-http.server'

const lookup = () =>
  vi.fn<
    (
      hostname: string,
      options: { all: true; verbatim: true },
    ) => Promise<Array<{ address: string; family: number }>>
  >()

describe('webhook socket destination policy', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '169.254.169.254',
    '100.64.0.1',
    '172.16.0.2',
    '192.168.1.1',
    '224.0.0.1',
    '240.1.1.1',
    '::1',
    '::ffff:127.0.0.1',
    'fd00::1',
    'fe80::1',
    '2001:db8::1',
  ])('rejects %s', (address) => {
    expect(isPublicWebhookAddress(address)).toBe(false)
  })
  it.each(['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111'])(
    'allows public %s',
    (address) => {
      expect(isPublicWebhookAddress(address)).toBe(true)
    },
  )
  it('rejects mixed DNS answers, rather than trusting the first address', async () => {
    const resolve = lookup()
    resolve.mockResolvedValueOnce([
      { address: '1.1.1.1', family: 4 },
      { address: '127.0.0.1', family: 4 },
    ])
    await expect(
      resolveWebhookHost('receiver.example', resolve),
    ).rejects.toThrow('non-public')
  })
  it('returns the exact validated address for the socket lookup', async () => {
    const resolve = lookup()
    resolve.mockResolvedValueOnce([{ address: '1.1.1.1', family: 4 }])
    await expect(
      resolveWebhookHost('receiver.example', resolve),
    ).resolves.toEqual({
      address: '1.1.1.1',
      family: 4,
    })
  })
})

describe('safeWebhookFetch response bodies', () => {
  const respond = async (status: number, chunkSizes: number[]) => {
    const req = Object.assign(new EventEmitter(), {
      end: vi.fn(),
      destroy: vi.fn(),
    })

    const send = (
      _url: URL,
      _options: RequestOptions,
      callback: (res: IncomingMessage) => void,
    ) => {
      const res = Object.assign(new EventEmitter(), {
        statusCode: status,
        headers: { 'content-type': 'text/plain' },
      })

      queueMicrotask(() => {
        // SAFETY: the fake response implements the events and fields safeWebhookFetch reads.
        callback(res as IncomingMessage)

        for (const size of chunkSizes) res.emit('data', Buffer.alloc(size, 97))

        if (req.destroy.mock.calls.length > 0) {
          const error = new Error('socket hang up')
          res.emit('error', error)
          req.emit('error', error)
        } else res.emit('end')
      })

      return req
    }

    const response = await safeWebhookFetch(
      'https://8.8.8.8/hook',
      { method: 'POST', body: '{}' },
      send,
    )

    return { response, req }
  }

  it('truncates an oversized 200 response instead of failing', async () => {
    const { response, req } = await respond(200, [5000, 5000, 5000])
    expect(response.status).toBe(200)
    expect(Buffer.byteLength(await response.text())).toBe(10_000)
    expect(req.destroy).toHaveBeenCalledTimes(1)
    expect(req.destroy).toHaveBeenCalledWith()
  })

  it('keeps an exact 10000 byte response without destroying the request', async () => {
    const { response, req } = await respond(200, [5000, 5000])
    expect(Buffer.byteLength(await response.text())).toBe(10_000)
    expect(req.destroy).not.toHaveBeenCalled()
  })

  it('reports the real status for an oversized error response', async () => {
    const { response } = await respond(500, [20_000])
    expect(response.status).toBe(500)
    expect(Buffer.byteLength(await response.text())).toBe(10_000)
  })
})
