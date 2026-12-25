import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'

import { ConnectorCredentialsCard } from './credentials-card'
import type { ConnectorSecretApi } from './credentials-card'

interface StoredName {
  secretName: string
  updatedAt: string
}

class FakeServer {
  stored: StoredName[] = []
  listFails = false
}

const server = new FakeServer()

const api: ConnectorSecretApi = {
  list: async () => {
    if (server.listFails) throw new Error('boom')

    return server.stored
  },
  set: async ({ data }) => {
    server.stored = [
      { secretName: data.secretName, updatedAt: '2026-12-25T01:00:00.000Z' },
    ]

    return { secretName: data.secretName, rotated: false }
  },
  remove: async () => ({ deleted: true }),
}

function renderCard() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  render(
    <QueryClientProvider client={client}>
      <ConnectorCredentialsCard
        workspaceId="ws"
        connectorId="c1"
        requiredSecrets={[]}
        canManage
        api={api}
      />
    </QueryClientProvider>,
  )
}

afterEach(() => {
  cleanup()
  server.stored = []
  server.listFails = false
})

describe('connector credentials card', () => {
  it('lists a secret by name once it is stored, and never shows its value', async () => {
    const user = userEvent.setup()
    renderCard()
    await screen.findByText('No credentials stored yet')

    await user.type(screen.getByPlaceholderText('access_key_id'), 'api_key')
    await user.type(screen.getByPlaceholderText('••••••••'), 'hunter2-secret')
    await user.click(screen.getByRole('button', { name: 'Set' }))

    await screen.findByText('api_key')
    expect(screen.queryByText('No credentials stored yet')).toBeNull()
    expect(screen.queryByText(/hunter2-secret/)).toBeNull()
  })

  it('says the list could not be loaded instead of claiming nothing is stored', async () => {
    server.listFails = true
    renderCard()

    await screen.findByText(/could not be loaded/)
    expect(screen.queryByText('No credentials stored yet')).toBeNull()

    server.listFails = false
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() =>
      expect(screen.queryByText(/could not be loaded/)).toBeNull(),
    )
    expect(screen.getByText('No credentials stored yet')).toBeTruthy()
  })
})
