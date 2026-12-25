import { paneKind } from '#/lib/workspace-state'
import type { PaneKind } from '#/lib/workspace-state'
import { useOpenRecord } from '#/components/models/record-home'

import { pluginIcon } from './plugin-icon'
import { usePluginPoints } from './use-plugin-points'

const PLUGIN_PAGE = /^\/plugins\/([^/?#]+)\/([^/?#]+)/

/** What a pane shows, drawn by the icon the sidebar gives its page. */
export function usePaneKind(href: string): PaneKind {
  const { pages } = usePluginPoints()
  const kind = paneKind(href)
  const { home } = useOpenRecord(href)
  const [, key, id] = PLUGIN_PAGE.exec(href) ?? []

  if (home) return { ...kind, icon: home.icon }

  if (!key) return kind

  const page = pages.find(
    (entry) => entry.extensionKey === key && entry.id === id,
  )

  return { ...kind, icon: pluginIcon(page?.declaration.icon) }
}
