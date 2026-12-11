import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { SettingsPasskeys } from './settings-passkeys'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('says the list could not be loaded straight away when the request is refused', async () => {
  vi.stubGlobal('fetch', async () =>
    Response.json({ message: 'Unauthorized' }, { status: 401 }),
  )

  render(
    <QueryClientProvider client={new QueryClient()}>
      <SettingsPasskeys />
    </QueryClientProvider>,
  )

  // Default retries would keep this on "Loading…" for several seconds, so the
  // one-second find below would time out.
  expect(await screen.findByText('Unauthorized')).toBeTruthy()
})
