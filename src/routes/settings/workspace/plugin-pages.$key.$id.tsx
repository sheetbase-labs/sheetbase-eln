import { createFileRoute } from '@tanstack/react-router'

import { PluginPage } from '#/components/extensions/plugin-page'

export const Route = createFileRoute(
  '/settings/workspace/plugin-pages/$key/$id',
)({ component: PluginSettingsPage })

function PluginSettingsPage() {
  const { key, id } = Route.useParams()

  return <PluginPage extensionKey={key} id={id} kind="settings-pages" />
}
