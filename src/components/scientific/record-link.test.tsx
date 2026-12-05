import { cleanup, render, screen } from '@testing-library/react'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { RecordLink } from './record-link'

async function renderLink(ui: React.ReactNode) {
  const router = createRouter({
    routeTree: createRootRoute({ component: () => ui }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })

  await router.load()

  return render(<RouterProvider router={router} />)
}

afterEach(() => cleanup())

describe('RecordLink', () => {
  it('renders as a real link with an accessible name when available', async () => {
    await renderLink(
      <RecordLink
        to="/samples/28"
        type="Sample"
        title="Sample 28"
        meta="Cell line"
      />,
    )
    const link = screen.getByRole('link', { name: 'Sample: Sample 28' })
    expect(link.getAttribute('href')).toBe('/samples/28')
    expect(screen.getByText('Cell line')).toBeTruthy()
  })

  it('renders as a non-interactive row when no `to` is provided', async () => {
    await renderLink(<RecordLink type="Dataset" title="Raw qPCR" />)
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getByText('Raw qPCR')).toBeTruthy()
  })

  it('renders the missing state honestly and never as a link', async () => {
    await renderLink(
      <RecordLink to="/x" type="Sample" title="Sample 99" state="missing" />,
    )
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getByText('Unavailable')).toBeTruthy()
  })

  it('renders the deleted state with a line-through title', async () => {
    await renderLink(
      <RecordLink to="/x" type="Protocol" title="Old SOP" state="deleted" />,
    )
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getByText('Deleted')).toBeTruthy()
    const title = screen.getByText('Old SOP')
    expect(title.className).toContain('line-through')
  })

  it('renders the permission-restricted state honestly', async () => {
    await renderLink(
      <RecordLink
        to="/x"
        type="Dataset"
        title="Private dataset"
        state="permission-restricted"
      />,
    )
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getByText('Permission restricted')).toBeTruthy()
  })

  it('preserves auxiliary actions and keeps them keyboard-operable', async () => {
    const onOpen = vi.fn()
    const user = userEvent.setup()
    await renderLink(
      <RecordLink
        to="/samples/28"
        type="Sample"
        title="Sample 28"
        actions={
          <button type="button" onClick={onOpen}>
            Open
          </button>
        }
      />,
    )
    const action = screen.getByRole('button', { name: 'Open' })
    await user.click(action)
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it('is keyboard focusable as a link', async () => {
    await renderLink(
      <RecordLink to="/samples/28" type="Sample" title="Sample 28" />,
    )
    const link = screen.getByRole('link', { name: 'Sample: Sample 28' })
    link.focus()
    expect(document.activeElement).toBe(link)
  })
})
