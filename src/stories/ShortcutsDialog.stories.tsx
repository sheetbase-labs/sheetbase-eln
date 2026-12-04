import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { Button } from '#/components/ui/button'
import { ShortcutProvider } from '#/components/shortcuts/shortcut-provider'
import {
  RegistryShortcutsDialog,
  ShortcutGroups,
  ShortcutKeys,
  ShortcutsDialog,
} from '#/components/shortcuts/shortcuts-dialog'
import { PANE_SHORTCUTS, SCOPED_SHORTCUTS } from '#/lib/shortcut-scopes'
import type { ShortcutDefinition } from '#/lib/shortcuts'

const DEFINITIONS: ShortcutDefinition[] = [
  {
    id: 'go-home',
    scope: 'global',
    keys: ['g h'],
    description: 'Go to Home',
  },
  {
    id: 'open-search',
    scope: 'global',
    keys: ['Mod+k'],
    description: 'Search everything',
  },
  ...PANE_SHORTCUTS,
  ...SCOPED_SHORTCUTS,
]

const meta = {
  title: 'Shortcuts/Dialog',
  component: ShortcutsDialog,
  tags: ['autodocs'],
  parameters: { layout: 'fullscreen' },
  args: { open: true, onOpenChange: () => {}, definitions: DEFINITIONS },
} satisfies Meta<typeof ShortcutsDialog>

export default meta

type Story = StoryObj<typeof meta>

export const Open: Story = {}

export const OneScope: Story = {
  args: { definitions: DEFINITIONS.filter((item) => item.scope === 'global') },
}

export const FromRegistry: Story = {
  render: function Render() {
    const [open, setOpen] = useState(true)

    return (
      <ShortcutProvider definitions={DEFINITIONS}>
        <div className="p-6">
          <Button onClick={() => setOpen(true)}>Show shortcuts</Button>
        </div>
        <RegistryShortcutsDialog open={open} onOpenChange={setOpen} />
      </ShortcutProvider>
    )
  },
}

export const Keys: Story = {
  render: () => (
    <div className="flex flex-col gap-2 text-body">
      <ShortcutKeys bindings={['Mod+k']} platform="mac" />
      <ShortcutKeys bindings={['Mod+k']} platform="other" />
      <ShortcutKeys bindings={['g h']} platform="mac" />
      <ShortcutKeys bindings={['Shift+?', '/']} platform="other" />
    </div>
  ),
}

export const Groups: Story = {
  render: () => <ShortcutGroups definitions={DEFINITIONS} platform="mac" />,
  parameters: { layout: 'padded' },
}
