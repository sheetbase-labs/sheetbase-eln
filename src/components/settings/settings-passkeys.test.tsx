import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { SettingsPasskeys } from './settings-passkeys'

const listUserPasskeys = vi.fn()

vi.mock('#/lib/auth-client', () => ({
  authClient: {
    passkey: {
      listUserPasskeys: () => listUserPasskeys(),
    },
  },
}))

afterEach(cleanup)

it('says the list could not be loaded straight away when the request is refused', async () => {
  listUserPasskeys.mockResolvedValue({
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
