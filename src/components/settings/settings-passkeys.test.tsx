import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { authClient } from '#/lib/auth-client'
import { SettingsPasskeys } from './settings-passkeys'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it('says the list could not be loaded straight away when the request is refused', async () => {
  const listUserPasskeys = vi
    .spyOn(authClient.passkey, 'listUserPasskeys')
    .mockResolvedValue({
      data: null,
      error: { message: 'Unauthorized' },
    })

  render(
    <QueryClientProvider client={new QueryClient()}>
      <SettingsPasskeys />
    </QueryClientProvider>,
  )

  // Default retries would keep this on "Loading…" for several seconds.
  expect(await screen.findByText('Unauthorized')).toBeTruthy()
  expect(listUserPasskeys).toHaveBeenCalledTimes(1)
})
