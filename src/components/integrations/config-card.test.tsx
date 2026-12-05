import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { ConnectorConfigCard } from './config-card'
import type { ConnectorWire } from '#/lib/connectors/types'

const network = vi.hoisted(() => {
  const requests: Array<{ url: string; body: string | null }> = []

  const fetchStub: typeof fetch = async (input, init) => {
    requests.push({
      url:
        input instanceof Request
          ? input.url
          : input instanceof URL
            ? input.href
            : input,
      body: z.string().safeParse(init?.body).data ?? null,
    })

    return Response.json({})
  }

  vi.stubGlobal('fetch', fetchStub)

  return { requests }
})

const CONNECTOR: ConnectorWire = {
  id: 'c1',
  workspace_id: 'ws',
  key: 'lab-bucket',
  name: 'Lab bucket',
  connector_type: 'storage',
  direction: 'inbound',
  status: 'active',
  parser_id: null,
  config: { adapter: 's3' },
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
}

function renderCard(canManage: boolean) {
  const client = new QueryClient()

  return render(
    <QueryClientProvider client={client}>
      <ConnectorConfigCard
        workspaceId="ws"
        connector={CONNECTOR}
        adapter="s3"
        canManage={canManage}
      />
    </QueryClientProvider>,
  )
}

afterEach(() => {
  cleanup()
  network.requests.length = 0
})

function updateRequests() {
  return network.requests.filter((request) =>
    request.url.includes('/rpc/update_connector'),
  )
}

describe('ConnectorConfigCard', () => {
  it('saves the bucket through updateConnector, keeping the adapter key', async () => {
    const user = userEvent.setup()
    renderCard(true)
    expect(screen.getByText('Not configured yet')).toBeTruthy()
    await user.type(screen.getByLabelText(/Bucket/), 'lab-data')
    await user.click(screen.getByRole('button', { name: 'Save settings' }))
    await waitFor(() => expect(updateRequests()).toHaveLength(1))

    const body = JSON.parse(updateRequests()[0]?.body ?? '{}')

    expect(body).toMatchObject({
      p_workspace_id: 'ws',
      p_connector_id: 'c1',
      p_config: { adapter: 's3', bucket: 'lab-data', forcePathStyle: false },
    })
  })

  it('shows field errors and does not call the server for an empty bucket', async () => {
    const user = userEvent.setup()
    renderCard(true)
    await user.click(screen.getByRole('button', { name: 'Save settings' }))
    expect(await screen.findByText('Bucket is required.')).toBeTruthy()
    expect(updateRequests()).toHaveLength(0)
  })

  it('tells a viewer who can set it instead of offering a form', () => {
    renderCard(false)
    expect(
      screen.getByText(/Ask a workspace owner, admin or data steward/),
    ).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Save settings' })).toBeNull()
  })
})
