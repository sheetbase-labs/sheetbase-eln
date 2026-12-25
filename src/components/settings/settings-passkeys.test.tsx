import type { ComponentProps } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'

import { SettingsPasskeys } from './settings-passkeys'

afterEach(cleanup)

function renderWith(error: { message: string; status?: number }) {
  // SAFETY: the page only reads `data`, `error.status` and `error.message`.
  const listPasskeys: ComponentProps<
    typeof SettingsPasskeys
  >['listPasskeys'] = async () => ({ data: null, error }) as never

  render(
    <QueryClientProvider client={new QueryClient()}>
      <SettingsPasskeys listPasskeys={listPasskeys} />
    </QueryClientProvider>,
  )
}

// Default retries would keep these on "Loading…" for several seconds, so the
// one-second finds below would time out.
it('says the list could not be loaded straight away when the read fails', async () => {
  renderWith({ message: 'Server error', status: 500 })
  expect(await screen.findByText('Couldn’t load your passkeys')).toBeTruthy()
})

it('says passkeys do not apply where nobody signs in, not that something broke', async () => {
  renderWith({ message: 'Unauthorized', status: 401 })
  expect(
    await screen.findByText(/This workspace opens without signing in/),
  ).toBeTruthy()
  expect(screen.queryByRole('alert')).toBeNull()
})
