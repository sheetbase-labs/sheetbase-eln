import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { renderPipeline as wrap } from './test-support'

import { WebhookCard } from './triggers-outputs'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('WebhookCard', () => {
  it('turns the webhook on and shows the token once', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          enabled: false,
          url: 'https://x/api/pipelines/webhook/d',
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          enabled: true,
          url: 'https://x/api/pipelines/webhook/d',
          token: 'tok-123',
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          enabled: false,
          url: 'https://x/api/pipelines/webhook/d',
        }),
      )

    vi.stubGlobal('fetch', fetchMock)
    wrap(<WebhookCard definitionId="d" />)
    fireEvent.click(await screen.findByText('Turn on'))
    expect(await screen.findByText('tok-123')).toBeTruthy()
    const [, init] = fetchMock.mock.calls[1] ?? []
    expect(JSON.parse(z.string().parse(init?.body))).toEqual({
      action: 'rotate',
    })
    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }))
    await waitFor(() => expect(screen.queryByText('tok-123')).toBeNull())
    expect(screen.getByRole('button', { name: 'Turn on' })).toBeTruthy()
  })

  it('refuses malformed webhook state instead of exposing its token', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () =>
        Response.json({
          enabled: 'true',
          url: 'https://x/api/pipelines/webhook/d',
          token: 'untrusted-token',
        }),
      ),
    )
    wrap(<WebhookCard definitionId="d" />)
    await screen.findByText(/expected boolean/)
    await waitFor(() =>
      expect(
        screen.getByRole<HTMLButtonElement>('button', { name: 'Turn on' })
          .disabled,
      ).toBe(true),
    )
    expect(screen.queryByText('untrusted-token')).toBeNull()
  })
})
