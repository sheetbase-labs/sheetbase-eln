import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { notebookDataClient } from '#/lib/notebook-data'
import { Toaster } from '#/components/ui/sonner'
import { RecordBoard } from './record-board'
import type { BoardCard } from './record-board'
import type { RecordWorkflow } from '#/lib/record-workflows'

const rpc = vi.spyOn(notebookDataClient, 'rpc')
const list = vi.spyOn(notebookDataClient, 'list')

const status = (
  key: string,
  label: string,
  category: RecordWorkflow['statuses'][number]['category'],
  position: number,
  setBy: RecordWorkflow['statuses'][number]['setBy'] = null,
) => ({ key, label, category, position, isInitial: false, setBy })

const WORKFLOW: RecordWorkflow = {
  id: 'w1',
  kind: 'report',
  source: 'kind',
  preset: 'reviewed',
  needsReview: true,
  needsSignature: false,
  reasonWhenBackwards: true,
  requiredFields: [],
  movedBy: 'editors',
  version: 1,
  canManage: false,
  statuses: [
    status('backlog', 'Backlog', 'not_started', 0),
    status('doing', 'Doing', 'active', 1),
    status('checking', 'Checking', 'in_review', 2, 'review'),
    status('shipped', 'Shipped', 'done', 3),
  ],
}

const CARDS: BoardCard[] = [
  { id: 'r1', ref: 'RPT-1', title: 'Stability summary', status: 'doing' },
  { id: 'r2', ref: 'RPT-2', title: 'Release memo', status: 'backlog' },
  { id: 'r3', ref: 'RPT-3', title: 'Closed out', status: 'shipped' },
]

function show(
  props: Partial<React.ComponentProps<typeof RecordBoard>> = {},
  board = <RecordBoard kind="report" cards={CARDS} canWrite {...props} />,
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  const router = createRouter({
    routeTree: createRootRoute({
      component: () => (
        <QueryClientProvider client={queryClient}>
          {board}
          <Toaster />
        </QueryClientProvider>
      ),
    }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })

  return {
    queryClient,
    ...render(<RouterProvider router={router} />),
  }
}

/** The board over a list whose second card's status can change. */
function showList() {
  let relist: (status: string) => void = () => undefined

  function List() {
    const [second, setSecond] = useState('backlog')

    relist = (next) => act(() => setSecond(next))

    return (
      <RecordBoard
        kind="report"
        cards={CARDS.map((card) =>
          card.id === 'r2' ? { ...card, status: second } : card,
        )}
        canWrite
      />
    )
  }

  return { ...show({}, <List />), relist: (next: string) => relist(next) }
}

beforeEach(() => {
  rpc.mockImplementation((name: string) =>
    Promise.resolve(name === 'record_workflow' ? WORKFLOW : null),
  )
  list.mockResolvedValue([{ metadata_version: 4 }])
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

async function column(name: RegExp) {
  return screen.findByRole('region', { name })
}

async function moveTo(card: string, target: string) {
  fireEvent.click(await screen.findByRole('button', { name: `Move ${card}` }))
  fireEvent.click(await screen.findByRole('menuitem', { name: target }))
}

describe('RecordBoard', () => {
  it('shows a column per status, in category order, each with its cards and count', async () => {
    show()

    const doing = await column(/^Doing, 1$/)

    expect(within(doing).getByText('Stability summary')).toBeTruthy()
    expect(await column(/^Backlog, 1$/)).toBeTruthy()
    expect(await column(/^Checking, 0$/)).toBeTruthy()
    expect(await column(/^Shipped, 1$/)).toBeTruthy()

    const categories = screen
      .getAllByRole('region')
      .map((r) => r.getAttribute('aria-label'))
      .filter((name) =>
        /^(Not started|Active|In review|Done)$/.test(name ?? ''),
      )

    expect(categories).toEqual(['Not started', 'Active', 'In review', 'Done'])
  })

  it('moves a record on its newest version and says so', async () => {
    show()
    await moveTo('RPT-2', 'Doing')

    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('move_record', {
        p_record_id: 'r2',
        p_to_status: 'doing',
        p_expected_metadata_version: 4,
        p_reason: null,
      }),
    )
  })

  it('keeps a moved card in its new column until the list shows the move', async () => {
    const { queryClient, relist } = showList()

    await moveTo('RPT-2', 'Doing')
    await screen.findByText(/moved to Doing/)
    await waitFor(() => expect(queryClient.isFetching()).toBe(0))

    // The refresh ended and the list still holds the old status.
    expect(await column(/^Doing, 2$/)).toBeTruthy()
    expect(await column(/^Backlog, 0$/)).toBeTruthy()

    relist('doing')
    expect(await column(/^Doing, 2$/)).toBeTruthy()

    // Later changes to the record show as they come.
    relist('backlog')
    expect(await column(/^Backlog, 1$/)).toBeTruthy()
  })

  it('puts a card back when the move fails', async () => {
    rpc.mockImplementation((name: string) =>
      name === 'record_workflow'
        ? Promise.resolve(WORKFLOW)
        : Promise.reject(new Error('No')),
    )
    show()
    await moveTo('RPT-2', 'Doing')
    await screen.findByText('No')

    expect(await column(/^Backlog, 1$/)).toBeTruthy()
  })

  it('undoes a move with a reason, since moving back needs one', async () => {
    show()
    await moveTo('RPT-2', 'Doing')
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))

    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith(
        'move_record',
        expect.objectContaining({
          p_to_status: 'backlog',
          p_reason: 'Undid the move to Doing',
        }),
      ),
    )
  })

  it('refreshes the moved record without invalidating root context', async () => {
    const { queryClient } = show()

    queryClient.setQueryData(['root-context'], { ok: true })
    queryClient.setQueryData(['notebook', 'record', 'r2'], { ok: true })
    await moveTo('RPT-2', 'Doing')

    await waitFor(() =>
      expect(
        queryClient.getQueryState(['notebook', 'record', 'r2'])?.isInvalidated,
      ).toBe(true),
    )
    expect(queryClient.getQueryState(['root-context'])?.isInvalidated).toBe(
      false,
    )
  })

  it('asks why before moving a record back, and sends the reason', async () => {
    show()
    await moveTo('RPT-3', 'Doing')

    const reason = await screen.findByRole('textbox', { name: 'Reason' })

    expect(rpc).not.toHaveBeenCalledWith('move_record', expect.anything())

    fireEvent.change(reason, { target: { value: 'Found a mistake' } })
    fireEvent.click(screen.getByRole('button', { name: 'Move to Doing' }))

    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith(
        'move_record',
        expect.objectContaining({
          p_to_status: 'doing',
          p_reason: 'Found a mistake',
        }),
      ),
    )
  })

  it('blocks a move to done that skips the review, and offers to send it for review', async () => {
    const send = vi.fn()

    show({ onSendForReview: send })
    await moveTo('RPT-1', 'Shipped')

    const guard = await screen.findByTestId('board-guard')

    expect(within(guard).getByText('Approval comes from a review')).toBeTruthy()
    expect(rpc).not.toHaveBeenCalledWith('move_record', expect.anything())

    fireEvent.click(
      within(guard).getByRole('button', { name: 'Send for review' }),
    )

    expect(send).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1' }))
    expect(screen.queryByTestId('board-guard')).toBeNull()
  })

  it('blocks a move to a status a review sets, and does not offer to send a record already in review', async () => {
    show({
      cards: [
        { id: 'r9', ref: 'RPT-9', title: 'Under review', status: 'checking' },
      ],
      onSendForReview: vi.fn(),
    })
    await moveTo('RPT-9', 'Shipped')

    const guard = await screen.findByTestId('board-guard')

    expect(within(guard).getByText('A reviewer decides')).toBeTruthy()
    expect(
      within(guard).queryByRole('button', { name: 'Send for review' }),
    ).toBeNull()
  })

  it('offers no move to someone who may only read, or on a locked card', async () => {
    const { unmount } = show({ canWrite: false })

    await column(/^Doing, 1$/)
    expect(screen.queryByRole('button', { name: /^Move RPT/ })).toBeNull()
    unmount()

    show({
      cards: [{ ...CARDS[0], locked: true }],
    })
    await column(/^Doing, 1$/)
    expect(screen.queryByRole('button', { name: /^Move RPT/ })).toBeNull()
  })

  it('offers the way to change the workflow only to a role that may manage it', async () => {
    const { unmount } = show()

    await column(/^Doing, 1$/)
    expect(
      screen.queryByRole('button', { name: 'Edit the workflow' }),
    ).toBeNull()
    unmount()

    rpc.mockImplementation((name: string) =>
      Promise.resolve(
        name === 'record_workflow' ? { ...WORKFLOW, canManage: true } : null,
      ),
    )
    show()
    expect(
      await screen.findByRole('button', { name: 'Edit the workflow' }),
    ).toBeTruthy()
  })

  it('keeps a card whose status the workflow no longer names, in a column of its own', async () => {
    show({
      cards: [{ id: 'r5', ref: 'RPT-5', title: 'Odd one', status: 'approved' }],
    })

    expect(await column(/^Approved, 1$/)).toBeTruthy()
  })
})
