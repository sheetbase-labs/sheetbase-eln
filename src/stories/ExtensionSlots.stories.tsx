import type { Meta, StoryObj } from '@storybook/tanstack-react'

import {
  ExtensionCommandGroup,
  ExtensionObjectActions,
} from '#/components/extensions/extension-slots'
import { Command, CommandInput, CommandList } from '#/components/ui/command'
import type { ResolvedExtensionContribution } from '#/lib/extensions/registry'

function contribution(
  overrides: Partial<ResolvedExtensionContribution> = {},
): ResolvedExtensionContribution {
  return {
    extensionId: 'ext-1',
    extensionKey: 'sample',
    manifestId: 'sheetbase.sample-panel',
    manifestVersion: '1.0.0',
    point: 'object-actions',
    id: 'open-panel',
    title: 'Open sample panel',
    requiredCapability: null,
    key: 'sample:object-actions:open-panel',
    ...overrides,
  }
}

const actions = [
  contribution(),
  contribution({
    id: 'draw-plate',
    title: 'Draw plate map',
    extensionKey: 'plate-tools',
    key: 'plate-tools:object-actions:draw-plate',
  }),
]

const commands = [
  contribution({
    point: 'commands',
    id: 'scan-code',
    title: 'Scan a code',
    key: 'sample:commands:scan-code',
  }),
  contribution({
    point: 'commands',
    id: 'export-package',
    title: 'Export evidence package',
    extensionKey: 'regulatory',
    key: 'regulatory:commands:export-package',
  }),
]

const meta = {
  title: 'Extensions/Object actions',
  component: ExtensionObjectActions,
  tags: ['autodocs'],
  args: { actions, onSelect: () => {} },
} satisfies Meta<typeof ExtensionObjectActions>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const NoActions: Story = {
  args: { actions: [] },
}

export const PaletteGroup: Story = {
  render: () => (
    <Command label="Commands" className="w-96 rounded-lg border border-border">
      <CommandInput placeholder="Search commands…" autoFocus={false} />
      <CommandList label="Commands">
        <ExtensionCommandGroup commands={commands} onSelect={() => {}} />
      </CommandList>
    </Command>
  ),
}
