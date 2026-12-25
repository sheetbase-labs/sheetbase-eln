import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'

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
})
