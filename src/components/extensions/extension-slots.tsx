import { Icon } from '#/components/icons'

import { Button } from '#/components/ui/button'
import { CommandGroup, CommandItem } from '#/components/ui/command'
import type { ResolvedExtensionContribution } from '#/lib/extensions/registry'
import { t } from '#/copy'

export function ExtensionObjectActions({
  actions,
  onSelect,
}: {
  actions: readonly ResolvedExtensionContribution[]
  onSelect: (action: ResolvedExtensionContribution) => void
}) {
  if (actions.length === 0) return null

  return (
    <>
      {actions.map((action) => (
        <Button
          key={action.key}
          type="button"
          size="sm"
          variant="quiet"
          title={t('settings.extensionsExtensionSlots.from', {
            title: action.title,
            extensionKey: action.extensionKey,
          })}
          onClick={() => onSelect(action)}
        >
          <Icon name="puzzle" className="size-3.5" aria-hidden />
          {action.title}
        </Button>
      ))}
    </>
  )
}

export function ExtensionCommandGroup({
  commands,
  onSelect,
}: {
  commands: readonly ResolvedExtensionContribution[]
  onSelect: (command: ResolvedExtensionContribution) => void
}) {
  if (commands.length === 0) return null

  return (
    <CommandGroup
      heading={t('settings.extensionsExtensionSlots.extensionsHeading')}
    >
      {commands.map((command) => (
        <CommandItem
          key={command.key}
          value={`${command.title} ${command.extensionKey}`}
          onSelect={() => onSelect(command)}
        >
          <Icon name="puzzle" className="size-4" aria-hidden />
          {command.title}
          <span className="ml-auto text-caption text-fg-muted">
            {command.extensionKey}
          </span>
        </CommandItem>
      ))}
    </CommandGroup>
  )
}
