import { createContext } from 'react'
import { z } from 'zod'

interface PhoneTab {
  label: unknown
  count?: unknown
}

/** The room a phone gives a tab row: 390px minus the page gutters. */
export const DEFAULT_PHONE_TABS_WIDTH = 345

export const PhoneTabsWidth = createContext<number | undefined>(undefined)

function phoneTabWidth(item: PhoneTab): number {
  const label = z.string().safeParse(item.label)
  const count = z.union([z.string(), z.number()]).safeParse(item.count)

  return (
    (label.success ? label.data.length * 7.6 : 120) +
    (count.success ? String(count.data).length * 7 + 6 : 0) +
    22
  )
}

/**
 * How many tabs a phone row keeps before the rest go under More. `current` is
 * the index of the open tab: it always stays in the row, so its width is
 * reserved and the first tabs make room for it.
 */
export function phoneTabsThatFit(
  items: readonly PhoneTab[],
  width: number,
  current?: number,
): number | undefined {
  const widths = items.map(phoneTabWidth)
  const all = widths.reduce((sum, w) => sum + w, 0)

  if (all <= width) return undefined
  const MORE = 72

  const reserved =
    current !== undefined && current >= 0 && current < items.length
      ? (widths[current] ?? 0)
      : 0

  let used = MORE + reserved
  let keep = 0

  for (const [index, w] of widths.entries()) {
    if (index === current) {
      keep += 1
      continue
    }

    used += w

    if (used > width) break
    keep += 1
  }

  return Math.max(1, keep)
}
