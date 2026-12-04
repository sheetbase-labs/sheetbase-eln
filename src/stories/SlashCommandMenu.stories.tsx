import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { SlashCommandMenu } from '#/components/notebook/slash-command-menu'

const meta = {
  title: 'Notebook/Slash command menu',
  component: SlashCommandMenu,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="relative h-[360px] w-[420px] rounded-md border border-dashed border-border p-4">
        <Story />
      </div>
    ),
  ],
  args: { query: '', selectedIndex: 0, onSelect: () => {} },
} satisfies Meta<typeof SlashCommandMenu>

export default meta

type Story = StoryObj<typeof meta>

export const AllOptions: Story = {}

export const Filtered: Story = { args: { query: 'tab', selectedIndex: 0 } }
