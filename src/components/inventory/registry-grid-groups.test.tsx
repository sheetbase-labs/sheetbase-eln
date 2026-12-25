import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { bandRow, RegistryGrid } from './registry-grid'
import type { RegistryColumn, RegistryRow } from './registry-grid'

for (const prop of ['offsetHeight', 'clientHeight'] as const) {
  Object.defineProperty(HTMLElement.prototype, prop, {
    configurable: true,
    get: () => 600,
  })
}

interface Row {
  id: string
  name: string
  kind: string
}

const columns: RegistryColumn<Row>[] = [
  { id: 'name', header: 'Name', accessorKey: 'name' },
  { id: 'kind', header: 'Kind', accessorKey: 'kind' },
  { id: 'extra', header: 'Extra', accessorFn: (r) => r.id },
]

const grouped: RegistryRow<Row>[] = [
  bandRow('Cells', 2),
  { id: 'a', name: 'Alpha', kind: 'Cells' },
  { id: 'b', name: 'Beta', kind: 'Cells' },
  bandRow('Media', 1),
  { id: 'c', name: 'Gamma', kind: 'Media' },
]

afterEach(cleanup)

function renderGrouped(groupedBy?: string) {
  return render(
    <RegistryGrid
      label="Rows"
      rows={grouped}
      columns={columns}
      getRowId={(row) => row.id}
      groupedBy={groupedBy}
    />,
  )
}

describe('RegistryGrid groups', () => {
  it('folds a group away when its header is pressed, and brings it back', async () => {
    renderGrouped()
    expect(screen.getByText('Alpha')).toBeTruthy()

    const header = screen.getByRole('button', { name: /Cells/ })

    await userEvent.click(header)
    expect(screen.queryByText('Alpha')).toBeNull()
    expect(screen.queryByText('Beta')).toBeNull()
    expect(screen.getByText('Gamma')).toBeTruthy()
    expect(header.getAttribute('aria-expanded')).toBe('false')

    await userEvent.click(header)
    expect(screen.getByText('Alpha')).toBeTruthy()
  })

  it('leaves out the column the rows are grouped by', () => {
    const { container } = renderGrouped('kind')

    const heads = [...container.querySelectorAll('thead th')].map((th) =>
      th.textContent.trim(),
    )

    expect(heads).not.toContain('Kind')
    expect(heads).toContain('Name')
  })

  it('names a group when its first columns are hidden', () => {
    render(
      <RegistryGrid
        label="Rows"
        rows={grouped}
        columns={columns.filter((column) => column.id !== 'name')}
        getRowId={(row) => row.id}
        groupedBy="kind"
      />,
    )

    expect(screen.getByRole('button', { name: /Cells/ })).toBeTruthy()
  })

  it('selects only the rows on screen, never those in a folded group', async () => {
    const setMany = vi.fn()

    render(
      <RegistryGrid
        label="Rows"
        rows={grouped}
        columns={columns}
        getRowId={(row) => row.id}
        bulk={{
          ids: ['c'],
          count: 1,
          has: (id) => id === 'c',
          setMany,
          toggle: vi.fn(),
          retain: vi.fn(),
          replace: vi.fn(),
          clear: vi.fn(),
        }}
      />,
    )

    await userEvent.click(screen.getByRole('button', { name: /Cells/ }))
    // Gamma is the only row left on screen and is ticked, so the box is on.
    const all = screen.getByRole('checkbox', { name: /select all/i })

    expect(all.getAttribute('aria-checked')).toBe('true')
    await userEvent.click(all)
    expect(setMany).toHaveBeenCalledWith(['c'], false)
  })
})
