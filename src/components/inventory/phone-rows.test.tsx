import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Button } from '#/components/ui/button'
import { RegistryGrid } from './registry-grid'
import type { RegistryColumn, RegistryGridProps } from './registry-grid'

interface Row {
  id: string
  page: string
  uses: number
  note: string
}

const rows: Row[] = [{ id: 'a', page: 'Samples', uses: 3, note: '—' }]

const retire = vi.fn()

const columns: RegistryColumn<Row>[] = [
  { id: 'page', header: 'Page', accessorKey: 'page' },
  { id: 'uses', header: 'Uses', accessorKey: 'uses' },
  { id: 'note', header: 'Note', accessorKey: 'note' },
  { id: 'shown', header: 'In sidebar', cell: () => <input type="checkbox" /> },
  {
    id: 'actions',
    header: '',
    cell: () => (
      <>
        <Button onClick={retire}>Retire</Button>
        <Button>Rename</Button>
      </>
    ),
  },
]

function renderGrid(props: Partial<RegistryGridProps<Row>> = {}) {
  return render(
    <RegistryGrid
      label="Pages"
      rows={rows}
      columns={columns}
      getRowId={(row) => row.id}
      selectable={false}
      {...props}
    />,
  )
}

describe('tables on a phone', () => {
  beforeEach(() =>
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: () => {},
      removeEventListener: () => {},
    })),
  )

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    retire.mockClear()
  })

  it('shows every column that says something, with a name for a bare number', () => {
    const { container } = renderGrid()
    const list = container.querySelector('[data-phone-rows]')

    expect(container.querySelector('table')).toBeNull()
    expect(list?.textContent).toContain('Samples')
    expect(list?.textContent).toMatch(/Uses\s*3/)
    expect(list?.textContent).not.toContain('Note')
  })

  it('keeps tick boxes and buttons in reach', async () => {
    renderGrid()
    expect(screen.getByRole('checkbox')).toBeTruthy()

    await userEvent.click(screen.getByRole('button', { name: /more/i }))
    await userEvent.click(screen.getByRole('button', { name: 'Retire' }))
    expect(retire).toHaveBeenCalledOnce()
  })

  it('stays a table where the page asks for one', () => {
    const { container } = renderGrid({ phoneRows: false })

    expect(container.querySelector('[data-phone-rows]')).toBeNull()
    expect(container.querySelector('table')).not.toBeNull()
  })
})
