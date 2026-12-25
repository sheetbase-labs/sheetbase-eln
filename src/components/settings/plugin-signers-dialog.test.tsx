import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { PluginSignersDialog } from './plugin-signers-dialog'

const none = { signers: [], installed: [] }

const probe = vi.hoisted(() => {
  const state = {
    reads: 0,
    adds: 0,
    answerFirstRead: (_response: Response) => {},
  }

  const withSigner = {
    signers: [
      { keyId: 'k1', name: 'Stranger Labs', source: 'lab', addedAt: null },
    ],
    installed: [],
  }

  // The read that opens the dialog is slow and started before the add, so it
  // answers with no signers; every later read sees the stored one. The data
  // client keeps the fetch it was made with, so this stands before imports.
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const url = input instanceof Request ? input.url : input.toString()

    if (url === '/api/plugins/trust') {
      state.reads += 1

      return state.reads === 1
        ? new Promise<Response>((resolve) => {
            state.answerFirstRead = resolve
          })
        : Promise.resolve(Response.json(withSigner))
    }

    if (url === '/api/db/rpc/add_plugin_trusted_key') {
      state.adds += 1

      return Promise.resolve(
        Response.json({ keyId: 'k1', name: 'Stranger Labs' }),
      )
    }

    return Promise.resolve(new Response('unexpected', { status: 500 }))
  })

  return state
})

afterEach(cleanup)

describe('PluginSignersDialog', () => {
  it('shows a signer added while the first read was still on its way', async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <PluginSignersDialog open onOpenChange={() => {}} />
      </QueryClientProvider>,
    )

    fireEvent.change(screen.getByLabelText('Name'), {
      target: { value: 'Stranger Labs' },
    })
    fireEvent.change(screen.getByLabelText(/Public key/), {
      target: { value: 'a'.repeat(44) },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Trust this signer' }))

    // The stale answer lands after the add finished.
    await waitFor(() => expect(probe.adds).toBe(1))
    await new Promise((resolve) => setTimeout(resolve, 20))
    probe.answerFirstRead(Response.json(none))

    expect(await screen.findByText('Stranger Labs')).toBeTruthy()
    expect(screen.queryByText('No signers yet.')).toBeNull()
  })
})
