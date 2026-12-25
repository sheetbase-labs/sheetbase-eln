import { useEffect, useState } from 'react'
import type { RefObject } from 'react'

// Side panels are columns from Tailwind's `xl` up, and only in a pane this
// wide: the same two limits workspace.css and the `xl:` classes use.
const WIDE_QUERY = '(min-width: 80rem)'
const PANE = '.mx-pane, .mx-embed'
const PANE_WIDTH = 1100

/** Whether a side panel has room as a column here, rather than as a sheet. */
export function usePanelFits(anchor: RefObject<HTMLElement | null>): boolean {
  const [fits, setFits] = useState(false)

  useEffect(() => {
    if (!('matchMedia' in globalThis) || !('ResizeObserver' in globalThis))
      return

    const query = globalThis.matchMedia(WIDE_QUERY)
    const pane = anchor.current?.closest(PANE)

    const measure = () => {
      setFits(query.matches && (!pane || pane.clientWidth >= PANE_WIDTH))
    }

    const observer = new ResizeObserver(measure)

    if (pane) observer.observe(pane)
    query.addEventListener('change', measure)
    measure()

    return () => {
      observer.disconnect()
      query.removeEventListener('change', measure)
    }
  }, [anchor])

  return fits
}
