import { t } from '#/copy'
import * as React from 'react'

import { BLOCK_PICKER_GROUPS } from '#/lib/blocks/registry'
import { cn } from '#/lib/utils'
import { Icon } from '#/components/icons'
import { useBlockChoices } from './block-choices'
import { Kbd } from '#/components/ui/kbd'
import {
  AI_GROUP_ID,
  COMMON_GROUP_ID,
  MATCH_GROUP_ID,
  PLUGIN_GROUP_ID,
  RECENT_GROUP_ID,
  slashCommandFilteredOptions,
} from './slash-command-options'
import type { SlashCommandOption } from './slash-command-options'
import { Card } from '#/components/ui/card'
import { Button } from '#/components/ui/button'

const NO_PLUGIN_OPTIONS: readonly SlashCommandOption[] = []

export interface SlashCommandMenuProps {
  withAi?: boolean

  pluginOptions?: readonly SlashCommandOption[]
  query: string
  selectedIndex: number
  onSelect: (type: string) => void

  style?: React.CSSProperties

  onHoverIndex?: (index: number) => void
  ref?: React.Ref<HTMLDivElement>
}

export function SlashCommandMenu({
  withAi = false,
  pluginOptions = NO_PLUGIN_OPTIONS,
  query,
  selectedIndex,
  onSelect,
  style,
  onHoverIndex,
  ref,
}: SlashCommandMenuProps) {
  const { options } = useBlockChoices()

  const filtered = React.useMemo(
    () => slashCommandFilteredOptions(query, withAi, pluginOptions, options),
    [query, withAi, pluginOptions, options],
  )

  if (filtered.length === 0) {
    return (
      <Card
        ref={ref}
        className="z-50 w-72 max-w-[calc(100vw-16px)] bg-popover text-prose text-fg-muted shadow-md"
        style={style}
        role="listbox"
        aria-label={t('notebook.slashCommandMenu.ariaLabel')}
      >
        {t('notebook.slashCommandMenu.noMatchingBlockTypes')}
      </Card>
    )
  }

  let optionIndex = -1

  return (
    <Card
      padding="none"
      ref={ref}
      className="z-50 max-h-[26rem] w-72 max-w-[calc(100vw-16px)] overflow-y-auto overscroll-contain bg-popover p-1 shadow-md"
      style={style}
      role="listbox"
      aria-label={t('notebook.slashCommandMenu.ariaLabel')}
    >
      <p className="px-2 py-1 text-caption font-medium text-fg-muted">
        {t('notebook.slashCommandMenu.ariaLabel')}
      </p>
      {[
        ...(withAi
          ? [{ id: AI_GROUP_ID, label: t('notebook.aiComposer.groupLabel') }]
          : []),
        { id: MATCH_GROUP_ID, label: '' },
        {
          id: COMMON_GROUP_ID,
          label: t('notebook.slashCommandMenu.commonGroup'),
        },
        {
          id: RECENT_GROUP_ID,
          label: t('notebook.slashCommandMenu.recentGroup'),
        },
        ...BLOCK_PICKER_GROUPS,
        ...(pluginOptions.length > 0
          ? [{ id: PLUGIN_GROUP_ID, label: t('plugins.screen.pickBlock') }]
          : []),
      ].map((group) => {
        const items = filtered.filter((opt) => opt.group === group.id)

        if (items.length === 0) return null

        return (
          <div key={group.id} className="mb-1">
            {group.label ? (
              <p className="px-2 py-1 text-micro font-semibold text-fg-muted">
                {group.label}
              </p>
            ) : null}
            {items.map((opt) => {
              optionIndex += 1
              const index = optionIndex
              const iconName = opt.icon
              const active = index === selectedIndex

              return (
                <Button
                  variant="quiet"
                  key={opt.type}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onMouseDown={(e) => {
                    e.preventDefault()
                    onSelect(opt.type)
                  }}
                  onMouseEnter={() => {
                    onHoverIndex?.(index)
                  }}
                  className={cn(
                    'h-auto w-full justify-start gap-2.5 whitespace-normal border-0 px-2.5 py-1.5 text-left text-prose font-normal max-md:h-auto',
                    active
                      ? 'bg-selection text-fg'
                      : 'text-fg hover:bg-surface-hover',
                  )}
                >
                  <Icon
                    name={iconName}
                    size={16}
                    className="shrink-0 text-fg-muted"
                  />
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {opt.label}
                  </span>
                  {active ? <Kbd className="shrink-0">↵</Kbd> : null}
                </Button>
              )
            })}
          </div>
        )
      })}
      <div className="sticky bottom-0 -mx-1 -mb-1 border-t bg-popover px-3 py-2">
        <p className="min-h-8 text-caption text-fg">
          {filtered.at(selectedIndex)?.description ?? ''}
        </p>
        <p className="text-micro text-fg-muted">
          {t('notebook.slashCommandMenu.toMoveEnterTo')}
        </p>
      </div>
    </Card>
  )
}
