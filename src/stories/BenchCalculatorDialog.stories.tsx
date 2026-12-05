import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { BenchCalculatorDialog } from '#/components/calculators/bench-calculator-dialog'

const meta = {
  title: 'Calculators/Bench calculator',
  component: BenchCalculatorDialog,
  tags: ['autodocs'],
  args: { open: true, onOpenChange: () => {}, onInsert: () => {} },
} satisfies Meta<typeof BenchCalculatorDialog>

export default meta

type Story = StoryObj<typeof meta>

export const InNotebook: Story = {}

export const InSheet: Story = { args: { onInsert: undefined } }
