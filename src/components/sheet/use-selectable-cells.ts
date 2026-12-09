import { useEffect } from 'react'
import type { RefObject } from 'react'

/**
 * A grid cell is read, not only edited: a double click on a cell that does not
 * open an editor selects its text, ready to copy. The grid itself keeps
 * pointer drags for choosing a range of cells.
 */
export function useSelectableCells(box: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const element = box.current

    if (!element) return undefined

    let timer = 0

    const select = (event: MouseEvent) => {
      const cell =
        event.target instanceof Element
          ? event.target.closest('[role="gridcell"]')
          : null

      if (!cell) return

      window.clearTimeout(timer)

      timer = window.setTimeout(() => {
        if (element.querySelector('.cell-editor')) return
        window.getSelection()?.selectAllChildren(cell)
      }, 0)
    }

    element.addEventListener('dblclick', select)

    return () => {
      window.clearTimeout(timer)
      element.removeEventListener('dblclick', select)
    }
  }, [box])
}
