import { useCallback, useMemo } from 'react'
import type { ReactNode } from 'react'
import { functionalUpdate } from '@tanstack/react-table'
import type {
  ColumnDef,
  OnChangeFn,
  RowData,
  RowSelectionState,
} from '@tanstack/react-table'
import type { DataGridFeatures } from '#/components/reui/data-grid/data-grid'

export type RegistryColumn<T extends RowData> = ColumnDef<DataGridFeatures, T>

export interface BandRow {
  readonly __band: string
  readonly __count?: number
  readonly __action?: ReactNode

  readonly __lead?: ReactNode
  readonly id: string
}

export type RegistryRow<T> = T | BandRow

export function bandRow(
  label: string,
  count?: number,
  action?: ReactNode,
  lead?: ReactNode,
): BandRow {
  return {
    __band: label,
    __count: count,
    __action: action,
    __lead: lead,
    id: `band:${label}`,
  }
}

export function isBand<T extends RowData>(row: RegistryRow<T>): row is BandRow {
  return '__band' in row
}

export function rightAligned<T extends RowData>(): Pick<
  RegistryColumn<T>,
  'meta'
> {
  return {
    meta: { headerClassName: 'text-right', cellClassName: 'text-right' },
  }
}

export function useRowFocus(
  selectedId: string | null,
  setSelectedId: (id: string | null) => void,
) {
  const rowSelection = useMemo<RowSelectionState>(
    () => (selectedId ? { [selectedId]: true } : {}),
    [selectedId],
  )

  const onRowSelectionChange = useCallback<OnChangeFn<RowSelectionState>>(
    (next) => {
      const value = functionalUpdate(next, rowSelection)
      const ids = Object.keys(value)
      const turnedOn = ids.find((id) => !Object.hasOwn(rowSelection, id))
      setSelectedId(turnedOn ?? ids.at(-1) ?? null)
    },
    [rowSelection, setSelectedId],
  )

  return { rowSelection, onRowSelectionChange }
}

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- TanStack cells expose raw native values; preserve the comparator's public coercion boundary.
export function compareCells(a: unknown, b: unknown): number {
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Native number pairs deliberately retain NaN and Infinity subtraction, not finite-number validation.
  if (typeof a === 'number' && typeof b === 'number') return a - b

  // oxlint-disable-next-line typescript/no-base-to-string -- Native left-before-right String coercion, including user-defined coercion and throws, is the sorting contract.
  return String(a ?? '').localeCompare(String(b ?? ''), 'en-GB', {
    numeric: true,
    sensitivity: 'base',
  })
}

export function gridHeight(count: number, max: number, rowHeight = 33): number {
  return Math.min(max, 31 + count * rowHeight + 14)
}
