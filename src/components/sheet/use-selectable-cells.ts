import { useEffect } from 'react'
import type { RefObject } from 'react'

/**
 * A grid cell is read, not only edited: a double click on a cell that does not
 * open an editor selects its text, ready to copy. The grid itself keeps
 * pointer drags for choosing a range of cells.
 */
export function useSelectableCells(box: RefObject<HTMLElement | null>) {
  useEffect(() => {
    let timer = 0

    // The grid is not there until the sheet has a column, so listen on the
    // page and only act on clicks inside the box.
    const select = (event: MouseEvent) => {
      const element = box.current

      const cell =
        element &&
        event.target instanceof Element &&
        element.contains(event.target)
          ? event.target.closest('[role="gridcell"]')
          : null

      if (!cell) return

      window.clearTimeout(timer)

      timer = window.setTimeout(() => {
        if (box.current?.querySelector('.cell-editor')) return
        window.getSelection()?.selectAllChildren(cell)
      }, 0)
    }

    document.addEventListener('dblclick', select, true)

    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('dblclick', select, true)
    }
  }, [box])
}
