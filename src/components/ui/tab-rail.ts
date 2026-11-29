import { useEffect } from 'react'
import type { RefObject } from 'react'

const ACTIVE = ':scope > [aria-current="page"], :scope > [data-active]'

/**
 * A tab strip that scrolls sideways: it marks which edges still hide tabs
 * (`data-fade-start`, `data-fade-end`, drawn as a fade in `styles.css`) and
 * keeps the current tab in view, so a long strip stays on one row and you can
 * always see where you are.
 */
export function useTabRail(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const rail = ref.current

    if (!rail) return

    const mark = () => {
      const max = rail.scrollWidth - rail.clientWidth

      rail.toggleAttribute('data-fade-start', rail.scrollLeft > 1)
      rail.toggleAttribute(
        'data-fade-end',
        max > 1 && rail.scrollLeft < max - 1,
      )
    }

    const reveal = () => {
      const tab = rail.querySelector<HTMLElement>(ACTIVE)

      if (!tab || rail.scrollWidth <= rail.clientWidth) return
      const edge = 32
      const left = tab.offsetLeft - edge
      const right = tab.offsetLeft + tab.offsetWidth + edge

      if (left < rail.scrollLeft) rail.scrollLeft = Math.max(0, left)
      else if (right > rail.scrollLeft + rail.clientWidth)
        rail.scrollLeft = right - rail.clientWidth
    }

    const update = () => {
      reveal()
      mark()
    }

    update()
    rail.addEventListener('scroll', mark, { passive: true })

    if (typeof ResizeObserver === 'undefined')
      return () => rail.removeEventListener('scroll', mark)
    const resize = new ResizeObserver(update)

    resize.observe(rail)

    for (const child of rail.children) resize.observe(child)

    const mutate = new MutationObserver(update)

    mutate.observe(rail, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['aria-current', 'data-active'],
    })

    return () => {
      rail.removeEventListener('scroll', mark)
      resize.disconnect()
      mutate.disconnect()
    }
  }, [ref])
}
