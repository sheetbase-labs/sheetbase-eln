import { useEffect } from 'react'
import type { RefObject } from 'react'

/**
 * A double click on a column's name renames it, as it does in a spreadsheet.
 * The grid keeps the name and the id apart, so the column is found by its
 * name; the first one with that name is the one renamed.
 */
export function useHeaderRename(
  box: RefObject<HTMLElement | null>,
  columns: readonly { id: string; label: string }[],
  onRename: (columnId: string) => void,
) {
  useEffect(() => {
    // The grid is not there until the sheet has a column, so listen on the
    // page and only act on clicks inside the box.
    const open = (event: MouseEvent) => {
      const header =
        event.target instanceof Element && box.current?.contains(event.target)
          ? event.target.closest('[role="columnheader"]')
          : null

      if (!header || event.target instanceof HTMLHRElement) return

      const text = header.textContent.trim()

      // The header also holds the column letter and the sort mark, so the
      // longest name found inside it is the column.
      const column = columns
        .filter((item) => text.includes(item.label))
        .sort((a, b) => b.label.length - a.label.length)
        .at(0)

      if (column) onRename(column.id)
    }

    document.addEventListener('dblclick', open, true)

    return () => document.removeEventListener('dblclick', open, true)
  }, [box, columns, onRename])
}
