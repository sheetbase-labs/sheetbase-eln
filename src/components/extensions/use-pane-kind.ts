import { paneKind } from '#/lib/workspace-state'
import type { PaneKind } from '#/lib/workspace-state'

import { pluginIcon } from './plugin-icon'
import { usePluginPoints } from './use-plugin-points'

const PLUGIN_PAGE = /^\/plugins\/([^/?#]+)\/([^/?#]+)/

/** What a pane shows, with a plugin page drawn by the icon the sidebar gives it. */
export function usePaneKind(href: string): PaneKind {
  const { pages } = usePluginPoints()
  const kind = paneKind(href)
  const [, key, id] = PLUGIN_PAGE.exec(href) ?? []

  if (!key) return kind

  const page = pages.find(
    (entry) => entry.extensionKey === key && entry.id === id,
  )

  return { ...kind, icon: pluginIcon(page?.declaration.icon) }
}
