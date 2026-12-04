import * as React from 'react'

import { placeBeside, readVisibleArea, watchVisibleArea } from './visible-area'
import type { FloatingPlacement } from './visible-area'

export interface Anchor {
  top: number
  bottom: number
  left: number
}

export function useAnchoredPlacement<T extends HTMLElement>(options: {
  open: boolean
  ref: React.RefObject<T | null>
  getAnchor: () => Anchor | null
  maxHeight: number
  prefer?: 'top' | 'bottom'
  gap?: number
}) {
  const { open, ref, maxHeight, prefer = 'bottom', gap } = options
  const getAnchorRef = React.useRef(options.getAnchor)

  React.useLayoutEffect(() => {
    getAnchorRef.current = options.getAnchor
  })

  const [placement, setPlacement] = React.useState<FloatingPlacement | null>(
    null,
  )

  const place = React.useCallback(() => {
    const el = ref.current
    const anchor = getAnchorRef.current()

    if (!el || !anchor) return

    const next = placeBeside({
      anchor,
      size: {
        width: el.offsetWidth,
        height: Math.min(el.scrollHeight, maxHeight),
      },
      area: readVisibleArea(),
      gap,
      prefer,
    })

    setPlacement((prev) =>
      prev &&
      Math.abs(prev.top - next.top) < 0.5 &&
      Math.abs(prev.left - next.left) < 0.5 &&
      Math.abs(prev.maxHeight - next.maxHeight) < 0.5 &&
      prev.side === next.side
        ? prev
        : next,
    )
  }, [ref, maxHeight, prefer, gap])

  React.useLayoutEffect(() => {
    if (!open) {
      setPlacement(null)

      return
    }

    place()
    const stop = watchVisibleArea(place)
    const el = ref.current

    const observer =
      el && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(place)
        : null

    if (el) {
      observer?.observe(el)

      for (const child of Array.from(el.children)) observer?.observe(child)
    }

    return () => {
      stop()
      observer?.disconnect()
    }
  }, [open, place, ref])

  React.useLayoutEffect(() => {
    if (open) place()
  })

  if (!placement) {
    return {
      style: {
        position: 'fixed',
        top: 0,
        left: 0,
        maxHeight,
        visibility: 'hidden',
      } satisfies React.CSSProperties,
      side: null,
    }
  }

  return {
    style: {
      position: 'fixed',
      top: placement.top,
      left: placement.left,
      maxHeight: Math.min(maxHeight, placement.maxHeight),
    } satisfies React.CSSProperties,
    side: placement.side,
  }
}
