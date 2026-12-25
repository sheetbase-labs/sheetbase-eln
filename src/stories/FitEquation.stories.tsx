import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { FitEquation } from '#/components/viz/fit-equation'

const meta = {
  title: 'Analysis/FitEquation',
  component: FitEquation,
} satisfies Meta<typeof FitEquation>

export default meta

type Story = StoryObj<typeof meta>

export const CurveFit: Story = {
  args: {
    equation:
      'y = 0.0412345 + (2.41876 - 0.0412345) / (1 + (x / 38.2716)^-1.0234)',
  },
}

export const Line: Story = {
  args: { equation: 'y = 1.2034512 + 0.0451233x' },
}
