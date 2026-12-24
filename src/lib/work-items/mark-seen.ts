import type { InfiniteData } from '@tanstack/react-query'

import type { InboxPage } from './data'
import { itemKey, workItemType } from './predicate'

// What the inbox shows once these items are marked seen: they leave "Needs
// action", and the counts on the tabs and type filters follow. Drawn before
// the server answers; the server's own pages replace it afterwards.
export function withItemsSeen(
  data: InfiniteData<InboxPage>,
  keys: ReadonlySet<string>,
): InfiniteData<InboxPage> {
  let gone = 0
  const byType: Record<string, number> = {}

  const pages = data.pages.map((page) => {
    const items = page.items.filter((item) => {
      if (!keys.has(itemKey(item))) return true

      gone += 1

      const type = workItemType(item.kind)
      byType[type] = (byType[type] ?? 0) + 1

      return false
    })

    return { ...page, items }
  })

  if (gone === 0) return data

  return {
    ...data,
    pages: pages.map((page) => {
      const types = { ...page.types }

      for (const [type, count] of Object.entries(byType)) {
        // SAFETY: the types counted above come from workItemType, so they
        // are keys of the page's type counts.
        const key = type as keyof typeof types

        types[key] = Math.max(0, (types[key] ?? 0) - count)
      }

      return {
        ...page,
        total: Math.max(0, page.total - gone),
        tabs: {
          ...page.tabs,
          'needs-action': Math.max(0, (page.tabs['needs-action'] ?? 0) - gone),
          'done-today': (page.tabs['done-today'] ?? 0) + gone,
        },
        types,
      }
    }),
  }
}
