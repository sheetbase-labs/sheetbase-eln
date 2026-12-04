import type { Column, RowData } from '@tanstack/react-table'
import type {
  DataGridFeatures,
  DataGridTableInstance,
} from '#/components/reui/data-grid/data-grid-features'

export function getColumnHeaderLabel<TData extends RowData, TValue>(
  column: Column<DataGridFeatures, TData, TValue>,
): string {
  const metaTitle = column.columnDef.meta?.headerTitle

  if (metaTitle !== undefined) return metaTitle
  const defHeader = column.columnDef.header

  if (defHeader !== undefined && !(defHeader instanceof Function)) {
    return defHeader
  }

  return String(column.id)
}

export function getDataGridHeaderSpans<TData extends object>(
  table: DataGridTableInstance<TData>,
) {
  const spans = new Map<string, Column<DataGridFeatures, TData, unknown>[]>()

  const families: Column<DataGridFeatures, TData, unknown>[][] = [
    table.getStartVisibleLeafColumns(),
    table.getCenterVisibleLeafColumns(),
    table.getEndVisibleLeafColumns(),
  ]

  for (const family of families) {
    for (let index = 0; index < family.length; index++) {
      const owner = family[index]
      const span = Math.floor(owner.columnDef.meta?.headerColSpan ?? 1)

      if (span < 2) continue

      const siblings = owner.parent?.columns ?? table.getAllColumns()
      const at = siblings.findIndex((sibling) => sibling.id === owner.id)

      const intended =
        at < 0
          ? []
          : siblings
              .slice(at + 1, at + span)
              .filter((sibling) => sibling.getIsVisible())

      const covered: Column<DataGridFeatures, TData, unknown>[] = []

      for (const sibling of intended) {
        const next = family.at(index + 1 + covered.length)

        if (next?.id !== sibling.id) break
        covered.push(next)
      }

      if (!covered.length) continue

      spans.set(owner.id, covered)
      index += covered.length
    }
  }

  return spans
}

export function toDataGridDomId(value: string): string {
  return value.replace(/[^\w-]/g, '_')
}
