/**
 * The board of a record list: a column per workflow status grouped by category,
 * a move through the Move to menu (the keyboard and phone way, the same call a
 * drag makes), the reasons a drop is refused, and nothing to move when the
 * person may only read.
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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { RecordBoard } from './record-board'
import type { BoardCard } from './record-board'
import type { RecordWorkflow } from '#/lib/record-workflows'

const client = vi.hoisted(() => ({
  list: vi.fn(),
  count: vi.fn(),
  rpc: vi.fn(),
}))

// oxlint-disable-next-line anti-slop/no-module-mocking -- The board reads the workflow and moves records through a module-level client; this suite supplies the workflow and records the calls.
vi.mock('#/lib/notebook-data', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  notebookDataClient: client,
}))

// oxlint-disable-next-line anti-slop/no-module-mocking -- A card opens its record through the router; this suite does not mount one.
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => vi.fn(),
  Link: ({
    to,
    children,
    className,
  }: {
    to: string
    children: React.ReactNode
    className?: string
  }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
}))

// oxlint-disable-next-line anti-slop/no-module-mocking -- Toasts render through a portal this suite does not mount.
vi.mock('#/components/ui/sonner', () => ({
  toast: Object.assign(vi.fn(), { error: vi.fn() }),
}))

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

function show(props: Partial<React.ComponentProps<typeof RecordBoard>> = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  return render(
    <QueryClientProvider client={queryClient}>
      <RecordBoard kind="report" cards={CARDS} canWrite {...props} />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  client.rpc.mockImplementation((name: string) =>
    Promise.resolve(name === 'record_workflow' ? WORKFLOW : null),
  )
  client.list.mockResolvedValue([{ metadata_version: 4 }])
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
      expect(client.rpc).toHaveBeenCalledWith('move_record', {
        p_record_id: 'r2',
        p_to_status: 'doing',
        p_expected_metadata_version: 4,
        p_reason: null,
      }),
    )
  })

  it('asks why before moving a record back, and sends the reason', async () => {
    show()
    await moveTo('RPT-3', 'Doing')

    const reason = await screen.findByRole('textbox', { name: 'Reason' })

    expect(client.rpc).not.toHaveBeenCalledWith(
      'move_record',
      expect.anything(),
    )

    fireEvent.change(reason, { target: { value: 'Found a mistake' } })
    fireEvent.click(screen.getByRole('button', { name: 'Move to Doing' }))

    await waitFor(() =>
      expect(client.rpc).toHaveBeenCalledWith(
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
    expect(client.rpc).not.toHaveBeenCalledWith(
      'move_record',
      expect.anything(),
    )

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

    client.rpc.mockImplementation((name: string) =>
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
