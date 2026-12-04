import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { Button } from '#/components/ui/button'
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from '#/components/ui/popover'

const meta = {
  title: 'UI/Popover',
  component: Popover,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
} satisfies Meta<typeof Popover>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {
  render: () => (
    <Popover defaultOpen>
      <PopoverTrigger render={<Button />}>Columns</PopoverTrigger>
      <PopoverContent>
        <div className="flex w-[240px] flex-col gap-1.5 p-3">
          <PopoverTitle className="font-heading text-title">
            Visible columns
          </PopoverTitle>
          {['Identifier', 'Load', 'Step yield', 'r²'].map((column, index) => (
            <label
              key={column}
              className="flex cursor-pointer items-center gap-2 text-body"
            >
              <input type="checkbox" defaultChecked={index < 3} />
              {column}
            </label>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  ),
}

export const SideAndAlign: Story = {
  render: () => (
    <Popover defaultOpen>
      <PopoverTrigger render={<Button icon="settings" />} />
      <PopoverContent align="start" sideOffset={8}>
        <div className="w-[260px] p-3">
          <PopoverTitle className="font-heading text-title">
            Chart settings
          </PopoverTitle>
          <p className="mb-0 mt-1 text-caption text-fg-muted">
            Applies to this block only. The dataset keeps its own units.
          </p>
        </div>
      </PopoverContent>
    </Popover>
  ),
}

export const ClosedByDefault: Story = {
  render: () => (
    <Popover>
      <PopoverTrigger render={<Button />}>Filters</PopoverTrigger>
      <PopoverContent>
        <div className="w-[240px] p-3 text-body">Nothing picked yet</div>
      </PopoverContent>
    </Popover>
  ),
}
