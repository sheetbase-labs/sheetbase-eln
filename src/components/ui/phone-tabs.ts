import { createContext } from 'react'
import { z } from 'zod'

interface PhoneTab {
  label: unknown
  count?: unknown
}

export const PhoneTabsWidth = createContext<number | undefined>(undefined)

function phoneTabWidth(item: PhoneTab): number {
  const label = z.string().safeParse(item.label)
  const count = z.union([z.string(), z.number()]).safeParse(item.count)

  return (
    (label.success ? label.data.length * 7.5 : 120) +
    (count.success ? String(count.data).length * 7 + 6 : 0) +
    16
  )
}

export function phoneTabsThatFit(
  items: readonly PhoneTab[],
  width: number,
): number | undefined {
  const all = items.reduce((sum, item) => sum + phoneTabWidth(item), 0)

  if (all <= width) return undefined
  const MORE = 64
  let used = MORE
  let keep = 0

  for (const item of items) {
    used += phoneTabWidth(item)

    if (used > width) break
    keep += 1
  }

  return Math.max(1, keep)
}
