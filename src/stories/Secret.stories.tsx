import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { Secret } from '#/components/ui/secret'

const meta = {
  title: 'UI/Secret',
  component: Secret,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
} satisfies Meta<typeof Secret>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {
  args: { value: 'sbk_live_7f3c1a90e4b24d5f8a06c2d1e9b04f77' },
}

export const CustomCopyLabel: Story = {
  args: {
    value: 'sbk_live_7f3c1a90e4b24d5f8a06c2d1e9b04f77',
    copyLabel: 'Copy token',
    copiedMessage: 'Token copied',
    failedMessage: 'Couldn’t copy. Select the token and copy it by hand.',
  },
}

export const LongValueWraps: Story = {
  args: {
    value:
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ3b3Jrc3BhY2UtMDFKOVo2MTVY',
  },
  decorators: [
    (Story) => (
      <div className="w-[420px]">
        <Story />
      </div>
    ),
  ],
}
