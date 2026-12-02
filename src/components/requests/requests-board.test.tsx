/**
 * Requests as a board: a card sits in the column of its stage, a handler's move
 * is the decision on the request (`decide_request`), a decline asks for a note
 * to the asker, and a request nobody may decide, or one already settled,
 * cannot be moved.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { RequestRow } from '#/lib/requests'

import { RequestsBoard } from './requests-board'

const client = vi.hoisted(() => ({
  list: vi.fn(),
  count: vi.fn(),
  rpc: vi.fn(),
}))

// oxlint-disable-next-line anti-slop/no-module-mocking -- The board decides requests through a module-level client; this suite records the calls.
vi.mock('#/lib/notebook-data', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  notebookDataClient: client,
}))

// oxlint-disable-next-line anti-slop/no-module-mocking -- A card opens its record through the router; this suite does not mount one.
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => vi.fn(),
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}))

// oxlint-disable-next-line anti-slop/no-module-mocking -- Toasts render through a portal this suite does not mount.
vi.mock('#/components/ui/sonner', () => ({
  toast: Object.assign(vi.fn(), { error: vi.fn() }),
}))

const request = (
  id: string,
  status: RequestRow['status'],
  kind = 'order',
): RequestRow => ({
  id,
  identifier: id.toUpperCase(),
  title: `Title ${id}`,
  kind,
  status,
  custom_fields: null,
  created_at: '2026-12-01T09:00:00Z',
  created_by_user_id: 'u1',
  project_id: null,
  note: null,
  decided_by: null,
  decided_at: null,
  decision_note: null,
})

const ROWS = [
  request('rq-1', 'requested'),
  request('rq-2', 'accepted'),
  request('rq-3', 'completed'),
  request('rq-4', 'requested', 'other'),
]

function show(handled: string[] = ['order']) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <RequestsBoard
        rows={ROWS}
        formNames={new Map()}
        askerNames={new Map([['u1', 'Ada']])}
        handled={new Set(handled)}
        isLoading={false}
      />
    </QueryClientProvider>,
  )
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

async function moveTo(card: string, target: string) {
  fireEvent.click(await screen.findByRole('button', { name: `Move ${card}` }))
  fireEvent.click(await screen.findByRole('menuitem', { name: target }))
}

describe('RequestsBoard', () => {
  it('puts each request in the column of its stage, grouped by category', async () => {
    show()

    expect(
      within(
        await screen.findByRole('region', { name: /^Requested, 2$/ }),
      ).getByText('Title rq-1'),
    ).toBeTruthy()
    expect(
      await screen.findByRole('region', { name: /^Accepted, 1$/ }),
    ).toBeTruthy()
    expect(
      await screen.findByRole('region', { name: /^Completed, 1$/ }),
    ).toBeTruthy()
    expect(
      await screen.findByRole('region', { name: /^Declined, 0$/ }),
    ).toBeTruthy()

    const categories = screen
      .getAllByRole('region')
      .map((r) => r.getAttribute('aria-label'))
      .filter((name) =>
        /^(Not started|Active|Done|Cancelled)$/.test(name ?? ''),
      )

    expect(categories).toEqual(['Not started', 'Active', 'Done', 'Cancelled'])
  })

  it('accepts a request the handler moves to Accepted', async () => {
    show()
    await moveTo('RQ-1', 'Accepted')

    await waitFor(() =>
      expect(client.rpc).toHaveBeenCalledWith('decide_request', {
        p_record_id: 'rq-1',
        p_decision: 'accepted',
        p_note: null,
      }),
    )
  })

  it('completes an accepted request', async () => {
    show()
    await moveTo('RQ-2', 'Completed')

    await waitFor(() =>
      expect(client.rpc).toHaveBeenCalledWith(
        'decide_request',
        expect.objectContaining({
          p_record_id: 'rq-2',
          p_decision: 'completed',
        }),
      ),
    )
  })

  it('asks for a note before declining and sends it to the asker', async () => {
    show()
    await moveTo('RQ-1', 'Declined')

    expect(client.rpc).not.toHaveBeenCalled()

    fireEvent.change(await screen.findByRole('textbox', { name: 'Reason' }), {
      target: { value: 'Out of stock' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Move to Declined' }))

    await waitFor(() =>
      expect(client.rpc).toHaveBeenCalledWith('decide_request', {
        p_record_id: 'rq-1',
        p_decision: 'declined',
        p_note: 'Out of stock',
      }),
    )
  })

  it('refuses a move back to Requested', async () => {
    show()
    await moveTo('RQ-2', 'Requested')

    expect(await screen.findByTestId('board-guard')).toBeTruthy()
    expect(client.rpc).not.toHaveBeenCalled()
  })

  it('leaves a settled request, and one of a form the person does not handle, where it is', async () => {
    show()
    await screen.findByRole('region', { name: /^Completed, 1$/ })

    expect(screen.queryByRole('button', { name: 'Move RQ-3' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Move RQ-4' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Move RQ-1' })).toBeTruthy()
  })

  it('offers no moves to someone who handles no form', async () => {
    show([])
    await screen.findByRole('region', { name: /^Requested, 2$/ })

    expect(screen.queryByRole('button', { name: /^Move RQ/ })).toBeNull()
  })
})
