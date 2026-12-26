import { t } from '#/copy'
import { useState } from 'react'

import { Button } from '#/components/ui/button'
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandFooter,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '#/components/ui/command'
import { Icon } from '#/components/icons'
import { usePluginPoints } from '#/components/extensions/use-plugin-points'
import { cn } from '#/lib/utils'
import { BLOCK_PICKER_GROUPS } from '#/lib/blocks/registry'
import { useBlockChoices } from './block-choices'

export const PLUGIN_BLOCK_PREFIX = 'plugin:'

export function AddBlockMenu({
  onAdd,
  after,
  open,
  onOpenChange,
}: {
  onAdd: (type: string) => void
  after?: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const choices = useBlockChoices()
  const plugins = usePluginPoints()

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('notebook.addBlockMenu.title')}
    >
      <Command label={t('notebook.addBlockMenu.title')}>
        <CommandInput
          aria-label={t('notebook.addBlockMenu.title')}
          placeholder={t('notebook.addBlockMenu.placeholder')}
        />
        <CommandList
          label={t('notebook.addBlockMenu.title')}
          className="max-h-[480px] max-md:max-h-none"
        >
          {BLOCK_PICKER_GROUPS.map((group) => {
            const items = choices.options.filter(
              (opt) => opt.group === group.id,
            )

            if (items.length === 0) return null

            return (
              <CommandGroup key={group.id} heading={group.label}>
                {items.map((opt) => (
                  <CommandItem
                    key={opt.type}
                    value={opt.label}
                    keywords={[opt.description, opt.type, group.label]}
                    onSelect={() => {
                      onAdd(opt.type)
                      onOpenChange(false)
                    }}
                    className="items-start"
                  >
                    <span className="mt-px inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-border bg-surface">
                      <Icon name={opt.icon} size={14} />
                    </span>
                    <span className="min-w-0">
                      <span className="block font-medium">{opt.label}</span>
                      <span className="block text-label text-fg-muted">
                        {opt.description}
                      </span>
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )
          })}
          {choices.plugins && plugins.blocks.length > 0 ? (
            <CommandGroup heading={t('plugins.screen.pickBlock')}>
              {plugins.blocks.map((item) => (
                <CommandItem
                  key={`${item.extensionKey}/${item.id}`}
                  value={item.declaration.title}
                  keywords={[item.declaration.description, item.extensionName]}
                  onSelect={() => {
                    onAdd(
                      `${PLUGIN_BLOCK_PREFIX}${item.extensionKey}/${item.id}`,
                    )
                    onOpenChange(false)
                  }}
                  className="items-start"
                >
                  <span className="mt-px inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-border bg-surface">
                    <Icon name="puzzle" size={14} />
                  </span>
                  <span className="min-w-0">
                    <span className="block font-medium">
                      {item.declaration.title}
                    </span>
                    <span className="block text-label text-fg-muted">
                      {item.declaration.description}
                    </span>
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
          <CommandEmpty>
            {t('notebook.addBlockMenu.noBlockTypeMatches')}
          </CommandEmpty>
        </CommandList>
        <CommandFooter>
          {after ? (
            <span className="ml-auto truncate max-md:ml-0">
              {t('notebook.addBlockMenu.addsAfterAfter', { after })}
            </span>
          ) : null}
        </CommandFooter>
      </Command>
    </CommandDialog>
  )
}

export function AddBlockControl({
  onInsert,
  after,
  label,
  variant = 'button',
  disabled,
  triggerId,
  className,
}: {
  onInsert: (type: string) => void
  after?: string
  label: string
  variant?: 'button' | 'icon'
  disabled?: boolean
  triggerId?: string
  className?: string
}) {
  const [open, setOpen] = useState(false)

  return (
    <>
      {variant === 'icon' ? (
        <Button
          id={triggerId}
          type="button"
          variant="secondary"
          size="icon"
          disabled={disabled}
          aria-label={label}
          className={cn('size-6 rounded-full', className)}
          onClick={() => setOpen(true)}
        >
          <Icon name="plus" size={12} />
        </Button>
      ) : (
        <Button
          id={triggerId}
          type="button"
          variant="secondary"
          size="sm"
          disabled={disabled}
          icon="plus"
          className={cn('justify-start', className)}
          onClick={() => setOpen(true)}
        >
          {label}
        </Button>
      )}
      <AddBlockMenu
        open={open}
        onOpenChange={setOpen}
        after={after}
        onAdd={onInsert}
      />
    </>
  )
}
