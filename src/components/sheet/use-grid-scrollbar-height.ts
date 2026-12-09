import { useEffect, useState } from 'react'
import type { RefObject } from 'react'

/**
 * The height of the sideways scrollbar when the grid inside the box has one.
 * A box sized to its rows would otherwise be a scrollbar too short, push the
 * last row out of view and bring up a second scrollbar, which narrows the
 * grid and shows the first again: the sheet would shake. Sizing the box for
 * the bar once it shows keeps the sheet still.
 */
export function useGridScrollbarHeight(
  box: RefObject<HTMLElement | null>,
): number {
  const [height, setHeight] = useState(0)

  useEffect(() => {
    const element = box.current

    if (!element) return undefined

    const measure = () => {
      const grid = element.querySelector('[role="grid"]')

      if (!(grid instanceof HTMLElement)) return

      const sideways = grid.scrollWidth > grid.clientWidth + 1
      const bar = grid.offsetHeight - grid.clientHeight

      setHeight((before) => (sideways ? Math.max(before, bar) : 0))
    }

    const observer = new ResizeObserver(measure)

    observer.observe(element)

    const grid = element.querySelector('[role="grid"]')

    if (grid) observer.observe(grid)
    measure()

    return () => observer.disconnect()
  }, [box])

  return height
}
