import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { Slider } from '#/components/ui/slider'

const meta = {
  title: 'UI/Slider',
  component: Slider,
  args: { defaultValue: 40, min: 0, max: 100, 'aria-label': 'Zoom' },
} satisfies Meta<typeof Slider>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Disabled: Story = { args: { disabled: true } }
