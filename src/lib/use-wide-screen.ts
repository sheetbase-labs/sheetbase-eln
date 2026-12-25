import { useLayoutEffect, useState } from 'react'

/**
 * The room `Inspector` needs to stand beside the page rather than behind a
 * button: the browser's width (Tailwind's `xl`) and, in a pane, the pane's own
 * (the container rule in `workspace.css`).
 */
const WIDE_SCREEN = '(min-width: 1280px)'
const WIDE_PANE = 1100

function hasRoom(pane: HTMLElement | null, query: MediaQueryList | null) {
  const wideScreen = query?.matches ?? true

  return wideScreen && (!pane || pane.clientWidth >= WIDE_PANE)
}

/**
 * Whether a record's side panel is in view beside the page. Give `ref` to any
 * element inside the page, so a page in a split pane answers for its own pane.
 */
export function useSideInView() {
  const [element, ref] = useState<HTMLElement | null>(null)
  const [inView, setInView] = useState(true)

  useLayoutEffect(() => {
    const pane = element?.closest<HTMLElement>('.workspace-page') ?? null

    const query =
      'matchMedia' in globalThis ? globalThis.matchMedia(WIDE_SCREEN) : null

    const update = () => setInView(hasRoom(pane, query))
    update()
    query?.addEventListener('change', update)

    const observer =
      pane && 'ResizeObserver' in globalThis ? new ResizeObserver(update) : null

    if (pane) observer?.observe(pane)

    return () => {
      query?.removeEventListener('change', update)
      observer?.disconnect()
    }
  }, [element])

  return { ref, inView }
}
