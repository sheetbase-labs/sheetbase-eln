import type { ComponentProps } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'

import { SettingsPasskeys } from './settings-passkeys'

afterEach(cleanup)

it('says the list could not be loaded straight away when the request is refused', async () => {
  // SAFETY: the page only reads `data` and `error.message` from the answer.
  const refused: ComponentProps<
    typeof SettingsPasskeys
  >['listPasskeys'] = async () =>
    ({
      data: null,
      error: { message: 'Unauthorized' },
    }) as never

  render(
    <QueryClientProvider client={new QueryClient()}>
      <SettingsPasskeys listPasskeys={refused} />
    </QueryClientProvider>,
  )

  // Default retries would keep this on "Loading…" for several seconds, so the
  // one-second find below would time out.
  expect(await screen.findByText('Unauthorized')).toBeTruthy()
})
