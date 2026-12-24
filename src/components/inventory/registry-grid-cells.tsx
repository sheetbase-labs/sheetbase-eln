import { createContext, useContext } from 'react'
import { isFunction } from '@tanstack/react-table'
import type { CellContext, RowData } from '@tanstack/react-table'
import type { ReactNode } from 'react'
import type { DataGridFeatures } from '#/components/reui/data-grid/data-grid'
import { isBand } from './registry-grid-data'
import type { RegistryColumn, RegistryRow } from './registry-grid-data'

type Row = RegistryRow<RowData>

type Context = CellContext<DataGridFeatures, Row>

type Current = {
  columns: RegistryColumn<Row>[]
  labelAt: number
}

/**
 * The columns a grid is showing right now. A cell reads them from here instead
 * of closing over them, so a new column list re-renders the cells and does not
 * remount them.
 */
export const GridColumns = createContext<Current | null>(null)

const cellFunctions = new Map<string, (context: Context) => ReactNode>()

/**
 * One cell function per column id, for good. The table renders a cell function
 * as a component, so a new function each render remounts every cell, which
 * closes an open menu and drops focus on a link whenever late data (an owner
 * name, a count) changes the column list.
 */
export function cellFor(id: string): (context: Context) => ReactNode {
  let cell = cellFunctions.get(id)

  if (!cell) {
    cell = (context) => <GridCell id={id} context={context} />
    cellFunctions.set(id, cell)
  }

  return cell
}

function GridCell({ id, context }: { id: string; context: Context }) {
  const current = useContext(GridColumns)
  const columns = current?.columns ?? []
  const labelAt = current?.labelAt ?? 0
  const column = columns.find((entry) => entry.id === id)

  if (!column) return null

  const index = columns.indexOf(column)

  const original = context.row.original

  if (!isBand(original)) {
    const cell = column.cell

    return isFunction(cell)
      ? cell(context)
      : (context.getValue<ReactNode>() ?? null)
  }

  const left = index === 0 ? '-ml-6 pl-6' : '-ml-2.5'

  const right = index === columns.length - 1 ? '-mr-6' : '-mr-2.5'

  const paint = `block h-[33px] bg-surface-muted ${left} ${right}`

  const reach =
    index === 0 ? 'min-w-[calc(100%+2.125rem)]' : 'min-w-[calc(100%+1.25rem)]'

  if (index === labelAt) {
    return (
      <span
        data-band=""

        className={`${paint} ${reach} relative flex w-max items-center gap-1.5 whitespace-nowrap font-sans text-label font-medium text-fg-muted`}
      >
        {original.__lead}
        {original.__band}
        {original.__count !== undefined ? (
          <span className="num -ml-0.5 font-normal">{original.__count}</span>
        ) : null}
      </span>
    )
  }

  if (index === columns.length - 1 && original.__action) {
    return (
      <span
        className={`${paint} flex items-center justify-end pr-6 text-label`}
      >
        {original.__action}
      </span>
    )
  }

  return <span className={paint} />
}
