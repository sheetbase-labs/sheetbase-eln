import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import {
  PageCreateProvider,
  RepeatedActions,
  useAutoOpenDialog,
  useHasPageCreate,
  useRunPageCreate,
  usePageCreate,
} from './page-create'

function Page({
  onCreate,
  kind = 'shipment',
}: {
  onCreate: (() => void) | null
  kind?: 'shipment' | 'request'
}) {
  usePageCreate(kind, onCreate)

  return null
}

function TopBar({ kind }: { kind: 'shipment' | 'request' }) {
  const run = useRunPageCreate()

  return (
    <button
      type="button"
      onClick={() =>
        screen.getByTestId('out').replaceChildren(String(run?.(kind)))
      }
    >
      New
    </button>
  )
}

describe('page create', () => {
  it('runs the open page’s own create step for its kind', () => {
    const onCreate = vi.fn()

    render(
      <PageCreateProvider>
        <output data-testid="out" />
        <TopBar kind="shipment" />
        <Page onCreate={onCreate} />
      </PageCreateProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'New' }))
    expect(onCreate).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('out').textContent).toBe('true')
  })

  it('declines when no page offers one for the kind, or the page withdrew it', () => {
    const onCreate = vi.fn()

    const view = render(
      <PageCreateProvider>
        <output data-testid="out" />
        <TopBar kind="request" />
        <Page onCreate={onCreate} />
      </PageCreateProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'New' }))
    expect(screen.getByTestId('out').textContent).toBe('false')

    view.rerender(
      <PageCreateProvider>
        <output data-testid="out" />
        <TopBar kind="shipment" />
        <Page onCreate={null} />
      </PageCreateProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'New' }))
    expect(onCreate).not.toHaveBeenCalled()
  })

  it('stops offering the step when the page leaves', () => {
    const onCreate = vi.fn()

    const view = render(
      <PageCreateProvider>
        <output data-testid="out" />
        <TopBar kind="shipment" />
        <Page onCreate={onCreate} />
      </PageCreateProvider>,
    )

    view.rerender(
      <PageCreateProvider>
        <output data-testid="out" />
        <TopBar kind="shipment" />
      </PageCreateProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'New' }))
    expect(onCreate).not.toHaveBeenCalled()
    expect(screen.getByTestId('out').textContent).toBe('false')
  })

  it('tells the top bar whether the open page makes the kind itself', () => {
    function Probe() {
      return (
        <output data-testid="has">
          {String(useHasPageCreate('shipment'))}
        </output>
      )
    }

    const view = render(
      <PageCreateProvider>
        <Probe />
        <Page onCreate={() => {}} />
      </PageCreateProvider>,
    )

    expect(screen.getByTestId('has').textContent).toBe('true')

    view.rerender(
      <PageCreateProvider>
        <Probe />
      </PageCreateProvider>,
    )

    expect(screen.getByTestId('has').textContent).toBe('false')
  })

  it('opens one form from a link when a menu repeats the page’s actions', () => {
    const onAutoOpened = vi.fn()

    function Form() {
      const [open, setOpen] = useAutoOpenDialog('shipment', true, onAutoOpened)

      return open ? (
        <button type="button" onClick={() => setOpen(false)}>
          Close form
        </button>
      ) : null
    }

    render(
      <PageCreateProvider>
        <output data-testid="out" />
        <TopBar kind="shipment" />
        <Form />
        <RepeatedActions>
          <Form />
        </RepeatedActions>
      </PageCreateProvider>,
    )
    expect(onAutoOpened).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Close form' }))
    expect(screen.queryByRole('button', { name: 'Close form' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'New' }))
    expect(screen.getAllByRole('button', { name: 'Close form' })).toHaveLength(
      1,
    )
  })
})
