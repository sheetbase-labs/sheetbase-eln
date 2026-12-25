import { createContext, useLayoutEffect, useState } from 'react'

interface Layout {
  count: number
  /** Sort and Group are icons, to leave room for the filters. */
  tight: boolean
  /** The toolbar has a line of its own, under the tabs. */
  own: boolean
}

/** Whether the toolbar is short of room, so Sort and Group show as icons. */
export const ToolbarTight = createContext(false)

const ROW = '[data-list-header], [data-toolbar]'

/**
 * What to try, best first: everything on the tabs' row, then with Sort and
 * Group as icons and fewer filters. A row that can't hold even one filter
 * gives the toolbar its own line, and the filters are counted again there.
 */
export function filterLayouts(total: number): Layout[] {
  const counts = Array.from({ length: total + 1 }, (_, index) => total - index)
  const least = Math.min(1, total)

  return [
    { count: total, tight: false, own: false },
    ...counts.flatMap((count) =>
      count >= least ? [{ count, tight: true, own: false }] : [],
    ),
    ...counts.map((count) => ({ count, tight: false, own: true })),
  ]
}

/** Whether everything on the row still sits on one line, inside its edges. */
function fits(row: HTMLElement, line: Element, own: boolean): boolean {
  const edge = row.getBoundingClientRect()

  // Nothing is laid out yet (or ever, in a test), so nothing can be too wide.
  if (edge.width === 0) return true

  const last = line.lastElementChild?.getBoundingClientRect()

  if (last && last.right > edge.right) return false

  if (own || line === row) return true

  const boxes = [
    ...row.querySelectorAll(':scope > *, [data-list-actions]'),
  ].flatMap((child) => {
    const box = child.getBoundingClientRect()

    return box.width > 1 && box.height > 1 ? [box] : []
  })

  const top = Math.min(...boxes.map((box) => box.top))
  const first = boxes.find((box) => box.top === top)

  return boxes.every((box) => !first || box.top < first.bottom)
}

/** How many quick filters have room beside Filter. The rest go in its panel. */
export function useQuickFilterRoom(
  /** One entry for each filter, saying what it reads as now. */
  labels: readonly string[],
  enabled: boolean,
) {
  const total = labels.length
  const [pills, setPills] = useState<HTMLElement | null>(null)
  const [tried, setTried] = useState({ row: '', step: 0 })
  const layouts = filterLayouts(total)
  const layout = layouts.at(tried.step) ?? layouts[0]

  // After every render: the tabs, their counts and the menus' labels all
  // change what is left. It settles, because each step goes one way.
  useLayoutEffect(() => {
    const row = pills?.closest<HTMLElement>(ROW)

    if (!enabled || !pills || !row) return

    const line = pills.closest('[data-list-toolbar-slot]') ?? row

    const measure = () => {
      // The filters themselves are left out, since folding one changes them.
      const others = [...row.children, ...line.children].flatMap((child) =>
        child === pills || child === line ? [] : [child.textContent],
      )

      const key = [row.clientWidth, ...labels, ...others].join('|')

      if (tried.row !== key) setTried({ row: key, step: 0 })
      else if (tried.step < layouts.length - 1 && !fits(row, line, layout.own))
        setTried({ row: key, step: tried.step + 1 })
    }

    measure()

    if (typeof ResizeObserver === 'undefined') return

    const watch = new ResizeObserver(measure)

    watch.observe(row)

    for (const tab of row.querySelectorAll('nav a, [role=tab]'))
      watch.observe(tab)

    return () => watch.disconnect()
  })

  return {
    setPills,
    count: enabled ? layout.count : 0,
    tight: enabled && layout.tight,
    own: enabled && layout.own,
  }
}
