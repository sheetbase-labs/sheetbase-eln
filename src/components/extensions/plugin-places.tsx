import * as React from 'react'
import { z } from 'zod'

import type { RecordAction } from '#/components/notebook/record-actions'
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from '#/components/ui/dropdown-menu'
import type { NotebookBlock } from '#/lib/notebook-data'
import type { PluginHookAnswer } from '#/lib/extensions/run-client'
import { appliesTo } from '#/lib/extensions/places'
import type { PluginValueBag } from '#/lib/extensions/plugin-values'
import { t } from '#/copy'

import { pluginIcon } from './plugin-icon'
import { pluginBlockBag } from './plugin-record-bag'
import { usePluginActionRunner } from './table-hooks'
import { usePluginPoints } from './use-plugin-points'

type ActionAnswer = Extract<PluginHookAnswer, { kind: 'action' }>

type PlaceBody = {
  kind: 'place-action'
  extensionKey: string
  point: 'record-actions' | 'block-actions' | 'slash-commands'
  itemId: string
  context: PluginValueBag
}

interface PluginActionHostValue {
  record: PluginValueBag | null
  run: (label: string, body: PlaceBody) => Promise<ActionAnswer | null>
}

const PluginActionContext = React.createContext<PluginActionHostValue | null>(
  null,
)

/**
 * Holds the one dialog a plugin's answer can open and runs actions for the
 * record the page is about, so every place (the record menu, a block's menu,
 * the slash menu) shares one answer view.
 */
export function PluginActionHost({
  record,
  children,
}: {
  record: PluginValueBag | null
  children: React.ReactNode
}) {
  const runner = usePluginActionRunner()
  const run = runner.run

  const value = React.useMemo(() => ({ record, run }), [record, run])

  return (
    <PluginActionContext.Provider value={value}>
      {children}
      {runner.dialog}
    </PluginActionContext.Provider>
  )
}

export function usePluginActionHost(): PluginActionHostValue | null {
  return React.useContext(PluginActionContext)
}

const nameSchema = z.string().min(1)

function kindOf(record: PluginValueBag | null): string | null {
  const kind = nameSchema.safeParse(record?.kind)

  return kind.success ? kind.data : null
}

/** Buttons plugins add to this record's ⋯ menu, as the same entries the menu already takes. */
export function usePluginRecordActions(): RecordAction[] {
  const host = usePluginActionHost()
  const points = usePluginPoints()
  const kind = kindOf(host?.record ?? null)

  return React.useMemo(() => {
    if (!host?.record || !kind) return []
    const { record, run } = host

    return points.recordActions
      .filter((item) => appliesTo(item.declaration.kinds, kind))
      .map((item) => ({
        id: `plugin:${item.extensionKey}:${item.id}`,
        label: item.declaration.title,
        icon: pluginIcon(item.declaration.icon),
        onSelect: () =>
          void run(item.declaration.title, {
            kind: 'place-action',
            extensionKey: item.extensionKey,
            point: 'record-actions',
            itemId: item.id,
            context: { record },
          }),
      }))
  }, [host, kind, points.recordActions])
}

/**
 * The plugin entries of a block's ⋯ menu, or nothing when no plugin offers any
 * for this kind of block (so a block without other menu entries gets no menu).
 */
export function usePluginBlockMenu(
  source: NotebookBlock | undefined,
): React.ReactNode | undefined {
  const block = React.useMemo(
    () => (source ? pluginBlockBag(source) : null),
    [source],
  )

  const host = usePluginActionHost()
  const points = usePluginPoints()
  const type = nameSchema.safeParse(block?.type).data ?? ''

  const items = points.blockActions.filter((item) =>
    appliesTo(item.declaration.blocks, type),
  )

  if (!block || !host?.record || items.length === 0) return undefined
  const { record, run } = host

  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuLabel>{t('plugins.places.menuHeading')}</DropdownMenuLabel>
        {items.map((item) => (
          <DropdownMenuItem
            key={`${item.extensionKey}/${item.id}`}
            icon={pluginIcon(item.declaration.icon)}
            title={t('plugins.places.from', {
              plugin: item.extensionName,
              description: item.declaration.description,
            })}
            onClick={() =>
              void run(item.declaration.title, {
                kind: 'place-action',
                extensionKey: item.extensionKey,
                point: 'block-actions',
                itemId: item.id,
                context: { record, block },
              })
            }
          >
            {item.declaration.title}
          </DropdownMenuItem>
        ))}
      </DropdownMenuGroup>
    </>
  )
}

/** Plugin entries after the page's own ones in a record's ⋯ menu. */
export function PluginRecordMenuItems() {
  const actions = usePluginRecordActions()

  if (actions.length === 0) return null

  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuLabel>{t('plugins.places.menuHeading')}</DropdownMenuLabel>
        {actions.map((action) => (
          <DropdownMenuItem
            key={action.id}
            icon={action.icon}
            onClick={() => action.onSelect?.()}
          >
            {action.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuGroup>
    </>
  )
}
