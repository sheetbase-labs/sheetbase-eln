import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { sendToTarget } from './lineage-emitter.server'

const target = (endpoint_url: string) => ({
  endpoint_url,
  auth_header_name: 'authorization',
})

describe('sendToTarget address policy', () => {
  const previous = process.env['SHEETBASE_ENV']

  beforeEach(() => {
    process.env['SHEETBASE_ENV'] = 'production'
    delete process.env['CONNECTOR_ALLOW_PRIVATE_HOSTS']
  })

  afterEach(() => {
    if (previous === undefined) delete process.env['SHEETBASE_ENV']
    else process.env['SHEETBASE_ENV'] = previous
  })

  it.each([
    'http://169.254.169.254/latest',
    'https://[::1]/api',
    'https://127.0.0.1/api',
    'https://user:pw@lineage.example.org/api',
    'ftp://lineage.example.org/api',
  ])('refuses %s before any network call', async (url) => {
    const doFetch = vi.fn<typeof fetch>()

    await expect(
      sendToTarget(target(url), null, { a: 1 }, doFetch),
    ).rejects.toThrow()
    expect(doFetch).not.toHaveBeenCalled()
  })

  it('never asks the fetcher to follow redirects', async () => {
    const doFetch = vi.fn<typeof fetch>(
      async () => new Response(null, { status: 202 }),
    )

    const status = await sendToTarget(
      target('https://lineage.example.org/api'),
      null,
      { a: 1 },
      doFetch,
    )

    expect(status).toBe(202)
    expect(doFetch.mock.calls[0]?.[1]).toMatchObject({
      method: 'POST',
      redirect: 'error',
    })
  })
})
