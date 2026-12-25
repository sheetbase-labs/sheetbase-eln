import { useLayoutEffect, useState } from 'react'
import type { RefObject } from 'react'

/** Whether an element is at least this wide. A pane, not the window, decides. */
export function useWideEnough(
  ref: RefObject<HTMLElement | null>,
  width: number,
): boolean {
  const [wide, setWide] = useState(false)

  useLayoutEffect(() => {
    const element = ref.current

    if (!element) return

    const read = () => setWide(element.clientWidth >= width)

    read()

    if (typeof ResizeObserver === 'undefined') return

    const observer = new ResizeObserver(read)
    observer.observe(element)

    return () => observer.disconnect()
  }, [ref, width])

  return wide
}
