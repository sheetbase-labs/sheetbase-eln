import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { Button } from '#/components/ui/button'
import { Kbd } from '#/components/ui/kbd'
import { Tooltip, TooltipProvider } from '#/components/ui/tooltip'

const meta = {
  title: 'UI/Tooltip',
  component: Tooltip,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  decorators: [
    (Story) => (
      <TooltipProvider>
        <Story />
      </TooltipProvider>
    ),
  ],
  args: {
    content: 'Copy the table as TSV',
    children: <Button icon="copy" aria-label="Copy the table as TSV" />,
  },
} satisfies Meta<typeof Tooltip>

export default meta

type Story = StoryObj<typeof meta>

export const OnAnIconButton: Story = {
  render: () => (
    <Tooltip content="Copy the table as TSV">
      <Button icon="copy" aria-label="Copy the table as TSV" />
    </Tooltip>
  ),
}

export const WithAKeyHint: Story = {
  render: () => (
    <Tooltip
      content={
        <span className="flex items-center gap-1.5">
          Search <Kbd>⌘K</Kbd>
        </span>
      }
    >
      <Button icon="search" aria-label="Search" />
    </Tooltip>
  ),
}

export const OnADisabledControl: Story = {
  render: () => (
    <Tooltip content="Signing needs a saved version. Save first.">
      <span tabIndex={0} className="inline-flex">
        <Button disabled>Sign section</Button>
      </span>
    </Tooltip>
  ),
}
