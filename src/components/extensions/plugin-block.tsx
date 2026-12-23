import { z } from 'zod'

import { t } from '#/copy'
import type { NotebookBlock } from '#/lib/notebook-data'
import { PluginScreen } from './plugin-screen'
import type { PluginScreenProps } from './plugin-screen'
import { operationAccess, usePluginPoints } from './use-plugin-points'
import { Card } from '#/components/ui/card'

const storedPayloadSchema = z.object({
  plugin: z.string().optional().catch(undefined),
  block: z.string().optional().catch(undefined),
  state: z.json().optional().catch(undefined),
})

export function PluginBlockView({
  payload,
  recordId,
  blockId,
  onState,
  insertBelow,
}: {
  payload: NotebookBlock['payload']
  recordId?: string
  blockId?: string

  onState?: PluginScreenProps['onState']

  insertBelow?: PluginScreenProps['insertBelow']
}) {
  const points = usePluginPoints()

  const body = storedPayloadSchema.parse(payload)

  const item = points.blocks.find(
    (b) => b.extensionKey === body.plugin && b.id === body.block,
  )

  if (points.isLoading) return null

  if (!item) {
    const known = body.plugin ? points.installed.get(body.plugin) : undefined

    return (
      <Card
        render={<p />}
        padding="sm"
        tone="plain"
        className="m-0 rounded-md border-dashed text-label text-fg-muted"
      >
        {t('plugins.screen.pluginBlockGone', {
          plugin: known?.name ?? body.plugin ?? '',
        })}
      </Card>
    )
  }

  const declaration = item.declaration

  return (
    <PluginScreen
      extensionKey={item.extensionKey}
      pluginName={item.extensionName}
      point="blocks"
      itemId={item.id}
      title={declaration.title}
      source={declaration.ui ? 'ui' : 'screen'}
      context={{
        plugin: item.extensionKey,
        block: item.id,
        recordId: recordId ?? null,
        blockId: blockId ?? null,

        readOnly: !onState,
      }}
      state={body.state}
      onState={onState}
      operations={operationAccess(points, item.extensionKey)}
      scopes={points.installed.get(item.extensionKey)?.scopes}
      insertBelow={insertBelow}
    />
  )
}
