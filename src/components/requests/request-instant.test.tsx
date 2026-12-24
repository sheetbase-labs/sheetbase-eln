import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { useInstantRows } from '#/lib/instant'
import type { RequestRow } from '#/lib/requests'

const decideRequest = vi.hoisted(() => vi.fn())

vi.mock('#/lib/requests', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#/lib/requests')>()),
  decideRequest,
}))

const { requestEntity, useDecideRequest } = await import('./request-instant')

const row: RequestRow = {
  id: 'r-1',
  identifier: 'REQ-1',
  title: 'Analyse the filtrate',
  kind: 'analysis_request',
  status: 'requested',
  custom_fields: null,
  created_at: '2026-12-01T00:00:00Z',
  created_by_user_id: 'u-1',
  project_id: null,
  note: null,
  decided_by: null,
  decided_at: null,
  decision_note: null,
}

function setup(onFailed = vi.fn()) {
  const queryClient = new QueryClient()

  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )

  const rows = [row]

  const view = renderHook(
    () => ({
      shown: useInstantRows(requestEntity, rows),
      decide: useDecideRequest({ onFailed }),
    }),
    { wrapper },
  )

  return { view, onFailed }
}

describe('deciding a request', () => {
  it('shows the decision before the server answers, then keeps it', async () => {
    let answer: () => void = () => {}

    decideRequest.mockReturnValue(
      new Promise<void>((resolve) => {
        answer = resolve
      }),
    )

    const { view } = setup()
    await waitFor(() =>
      expect(view.result.current.shown?.[0]?.status).toBe('requested'),
    )

    let done: Promise<void> = Promise.resolve()

    act(() => {
      done = view.result.current.decide.run({
        id: 'r-1',
        decision: 'accepted',
        note: 'On it',
      })
    })

    await waitFor(() =>
      expect(view.result.current.shown?.[0]?.status).toBe('accepted'),
    )
    expect(view.result.current.shown?.[0]?.decision_note).toBe('On it')

    await act(async () => {
      answer()
      await done
    })

    expect(view.result.current.shown?.[0]?.status).toBe('accepted')
  })

  it('puts the request back and hands over the note when the server refuses', async () => {
    decideRequest.mockRejectedValue(
      new Error('this request is already declined'),
    )

    const { view, onFailed } = setup()
    await waitFor(() =>
      expect(view.result.current.shown?.[0]?.status).toBe('requested'),
    )

    await act(async () => {
      await view.result.current.decide.run({
        id: 'r-1',
        decision: 'declined',
        note: 'Out of scope',
      })
    })

    expect(view.result.current.shown?.[0]?.status).toBe('requested')

    expect(onFailed).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'this request is already declined' }),
      { id: 'r-1', decision: 'declined', note: 'Out of scope' },
    )
  })
})
