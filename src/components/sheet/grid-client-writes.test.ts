import { describe, expect, it, vi } from 'vitest'

import { gridWrites } from './grid-client-writes'
import type { GridClientLayout } from './grid-client-layout'
import type { SheetbaseGridColumn, SheetbaseGridProps } from './sheetbase-grid'

type Mutation = Parameters<ReturnType<typeof gridWrites>['onMutation']>[0]

function mutation(direction?: 'backward'): Mutation {
  return {
    label: 'Edit A1',
    cells: [{ address: 'A1', before: 'old', after: 'new' }],
    columnWidths: [],
    at: '2026-11-13T00:00:00.000Z',
    ...(direction ? { direction } : null),
  }
}

function setup() {
  const onCellsChange = vi.fn()

  const column: SheetbaseGridColumn = {
    id: 'name',
    label: 'Name',
    source: 'bound',
    type: 'text',
  }

  const layout: GridClientLayout = {
    columns: [column],
    rows: [{ id: 'row-1', cells: [''] }],
    columnIndex: new Map([['name', 0]]),
    rowIndex: new Map<string | undefined, number>([['row-1', 0]]),
  }

  const props: SheetbaseGridProps = {
    columns: layout.columns,
    rows: layout.rows,
    onCellsChange,
  }

  return { onCellsChange, onMutation: gridWrites(props, layout).onMutation }
}

describe('gridWrites onMutation', () => {
  it('saves an edit as before to after', () => {
    const { onCellsChange, onMutation } = setup()

    onMutation(mutation())

    expect(onCellsChange).toHaveBeenCalledWith(
      [expect.objectContaining({ previous: 'old', next: 'new' })],
      'edit',
    )
  })

  it('saves an undo as after back to before', () => {
    const { onCellsChange, onMutation } = setup()

    onMutation(mutation('backward'))

    expect(onCellsChange).toHaveBeenCalledWith(
      [expect.objectContaining({ previous: 'new', next: 'old' })],
      'edit',
    )
  })
})
