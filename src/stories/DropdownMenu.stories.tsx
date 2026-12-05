import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'

const meta = {
  title: 'UI/Dropdown menu',
  component: DropdownMenu,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
} satisfies Meta<typeof DropdownMenu>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {
  render: () => (
    <DropdownMenu defaultOpen>
      <DropdownMenuTrigger render={<Button icon="more" />} />
      <DropdownMenuContent>
        <DropdownMenuItem icon="edit">Rename</DropdownMenuItem>
        <DropdownMenuItem icon="copy" hint="⌘D">
          Duplicate
        </DropdownMenuItem>
        <DropdownMenuItem icon="download">Export as CSV</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem icon="archive">Archive</DropdownMenuItem>
        <DropdownMenuItem icon="x" danger>
          Delete block
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  ),
}

export const Grouped: Story = {
  render: () => (
    <DropdownMenu defaultOpen>
      <DropdownMenuTrigger render={<Button />}>Add to</DropdownMenuTrigger>
      <DropdownMenuContent>
        {/* A label must sit inside its group: Base UI's `Menu.GroupLabel` reads
            `MenuGroupContext` and throws without it, which unmounts the menu. */}
        <DropdownMenuGroup>
          <DropdownMenuLabel>This record</DropdownMenuLabel>
          <DropdownMenuItem icon="plus">Block</DropdownMenuItem>
          <DropdownMenuItem icon="plus">Figure</DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuGroup>
          <DropdownMenuLabel>Elsewhere</DropdownMenuLabel>
          <DropdownMenuItem icon="link">Propose to a notebook</DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  ),
}

export const WithDisabledItem: Story = {
  render: () => (
    <DropdownMenu defaultOpen>
      <DropdownMenuTrigger render={<Button />}>Run</DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem icon="play">Run now</DropdownMenuItem>
        <DropdownMenuItem icon="clock" disabled>
          Schedule (not in this release)
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  ),
}
