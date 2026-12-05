import type { Cell } from '@tanstack/react-table'
import type { DataGridFeatures } from '#/components/reui/data-grid/data-grid-features'
import { cn } from '#/lib/utils'

export type DataGridCellSelectionCellAttrs = {
  'aria-selected': boolean
  'data-col-id': string
  'data-cell-selected': true | undefined
  'data-cell-focused': true | undefined
  'data-cell-edge-top': true | undefined
  'data-cell-edge-right': true | undefined
  'data-cell-edge-bottom': true | undefined
  'data-cell-edge-left': true | undefined
}

export function getDataGridCellSelectionCellAttrs<TData extends object>(
  cell: Cell<DataGridFeatures, TData, unknown>,
): DataGridCellSelectionCellAttrs {
  const selected = cell.getIsSelected()
  const edges = cell.getSelectionEdges()

  return {
    'aria-selected': selected,
    'data-col-id': cell.column.id,
    'data-cell-selected': selected || undefined,
    'data-cell-focused': cell.getIsFocused() || undefined,
    'data-cell-edge-top': edges.top || undefined,
    'data-cell-edge-right': edges.right || undefined,
    'data-cell-edge-bottom': edges.bottom || undefined,
    'data-cell-edge-left': edges.left || undefined,
  }
}

export const dataGridCellSelectionCellClasses = cn(
  'relative select-none',

  'data-[cell-selected]:bg-foreground/4',
  'data-[cell-selected]:data-pinned:bg-[color-mix(in_oklab,var(--foreground)_4%,var(--data-grid-surface,var(--data-grid-card-surface,var(--background))))]',
  'data-[cell-focused]:bg-transparent!',
  'data-[cell-focused]:data-pinned:bg-[color:var(--data-grid-surface,var(--data-grid-card-surface,var(--background)))]!',

  "data-[cell-selected]:before:pointer-events-none data-[cell-selected]:before:absolute data-[cell-selected]:before:top-[var(--data-grid-overlay-top,-1px)] data-[cell-selected]:before:start-[var(--data-grid-overlay-start,-1px)] data-[cell-selected]:before:end-[var(--data-grid-overlay-end,-1px)] data-[cell-selected]:before:bottom-[var(--data-grid-overlay-bottom,-1px)] data-[cell-selected]:before:border-ring data-[cell-selected]:before:content-['']",
  "data-[cell-focused]:before:pointer-events-none data-[cell-focused]:before:absolute data-[cell-focused]:before:top-[var(--data-grid-overlay-top,-1px)] data-[cell-focused]:before:start-[var(--data-grid-overlay-start,-1px)] data-[cell-focused]:before:end-[var(--data-grid-overlay-end,-1px)] data-[cell-focused]:before:bottom-[var(--data-grid-overlay-bottom,-1px)] data-[cell-focused]:before:border-ring data-[cell-focused]:before:content-['']",

  'data-[cell-selected]:before:border-e data-[cell-selected]:before:border-b',
  'data-[cell-selected]:not-data-[cell-edge-right]:before:border-e-border',
  'data-[cell-selected]:not-data-[cell-edge-bottom]:before:border-b-border',

  'data-[cell-focused]:not-data-[cell-selected]:before:border',
  'data-[cell-edge-top]:before:border-t data-[cell-edge-right]:before:border-e data-[cell-edge-bottom]:before:border-b data-[cell-edge-left]:before:border-s',

  'in-data-[cell-filling]:data-[cell-selected]:before:hidden',
  'in-data-[cell-filling]:data-[cell-focused]:before:hidden',

  'in-data-[cell-editing]:data-[cell-focused]:before:hidden',

  'in-[tr:last-child]:[--data-grid-overlay-bottom:0px]',

  'in-[tr:first-child]:[--data-grid-overlay-top:0px]',
  'first:[--data-grid-overlay-start:0px]',
  'last:[--data-grid-overlay-end:0px]',

  '[&:has(+td[data-pinned])]:[--data-grid-overlay-end:0px]',
  '[&:has(+[data-slot=data-grid-table-fill-body-cell]:last-child)]:[--data-grid-overlay-end:0px]',
  '[&:has(+[data-slot=data-grid-table-fill-body-cell]+td[data-pinned])]:[--data-grid-overlay-end:0px]',
  '[td[data-pinned]+&]:[--data-grid-overlay-start:0px]',

  'data-[cell-fill-target]:bg-foreground/4',
  'data-[cell-fill-target]:data-pinned:bg-[color-mix(in_oklab,var(--foreground)_4%,var(--data-grid-surface,var(--data-grid-card-surface,var(--background))))]',
)
