import {
  cleanup,
  fireEvent,
  render as renderBare,
  screen,
  waitFor,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ListToolbar, ViewControls } from './list'

afterEach(cleanup)

/** The toolbar loads the choices of a list's quick filters. */
function render(ui: ReactElement) {
  const client = new QueryClient()

  return renderBare(ui, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  })
}

describe('registry list search box', () => {
  it('keeps every character of a burst that outruns the route round-trip', async () => {
    const onSearch = vi.fn()
    render(
      <ListToolbar
        q=""
        onSearch={onSearch}
        placeholder="Search samples"
        label="Search samples"
      />,
    )
    const field = screen.getByLabelText<HTMLInputElement>('Search samples')

    fireEvent.change(field, { target: { value: 'S' } })
    fireEvent.change(field, { target: { value: 'SM' } })
    fireEvent.change(field, { target: { value: 'SMP-2248' } })

    expect(field.value).toBe('SMP-2248')
    await waitFor(() => expect(onSearch).toHaveBeenCalledTimes(1))
    expect(onSearch).toHaveBeenCalledWith('SMP-2248')
  })

  it('adopts a query the route changes outside the field', () => {
    const props = {
      onSearch: () => {},
      placeholder: 'Search samples',
      label: 'Search samples',
    }

    const { rerender } = render(<ListToolbar q="M-48" {...props} />)
    const field = screen.getByLabelText<HTMLInputElement>('Search samples')
    expect(field.value).toBe('M-48')

    rerender(<ListToolbar q="" {...props} />)
    expect(field.value).toBe('')
  })
})

describe('registry list toolbar', () => {
  it('renders no Sort menu for a route that supplies no onSort', () => {
    render(<ViewControls sorts={['Created', 'ID', 'Name']} />)
    expect(screen.queryByRole('button', { name: /Sort/ })).toBeNull()
  })

  it('applies the chosen sort key through onSort', async () => {
    const user = userEvent.setup()
    const onSort = vi.fn()
    render(
      <ViewControls sorts={['Updated', 'ID']} sort="Updated" onSort={onSort} />,
    )

    screen.getByRole('button', { name: 'Sort: Updated' }).focus()
    await user.keyboard('{ArrowDown}')
    await user.click(await screen.findByRole('menuitem', { name: 'ID' }))

    expect(onSort).toHaveBeenCalledWith('ID')
  })

  it('renders no Filter or Fields menu without a handler', () => {
    render(
      <ListToolbar
        q=""
        onSearch={() => {}}
        placeholder="Search samples"
        label="Search samples"
        views={{ sorts: ['Created'], fields: ['ID', 'Name'] }}
      />,
    )
    expect(screen.queryByRole('button', { name: 'Filter' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Fields' })).toBeNull()
  })

  it('reports a column toggle with the field the route must hide', async () => {
    const user = userEvent.setup()
    const onToggleField = vi.fn()
    render(
      <ListToolbar
        q=""
        onSearch={() => {}}
        placeholder="Search samples"
        label="Search samples"
        views={{
          sorts: ['Created'],
          onSort: () => {},
          fields: ['ID', 'Name'],
          hiddenFields: ['Name'],
          onToggleField,
        }}
      />,
    )

    screen.getByRole('button', { name: 'Fields' }).focus()
    await user.keyboard('{ArrowDown}')
    await user.click(await screen.findByRole('menuitem', { name: 'ID' }))

    expect(onToggleField).toHaveBeenCalledWith('ID')
  })
})
