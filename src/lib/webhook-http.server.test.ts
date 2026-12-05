// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import {
  isPublicWebhookAddress,
  resolveWebhookHost,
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
