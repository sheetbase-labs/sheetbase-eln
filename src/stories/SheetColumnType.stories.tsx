import type { Meta, StoryObj } from '@storybook/tanstack-react'
import { expect, screen } from 'storybook/test'

import { SheetColumnType } from '#/components/sheet/sheet-column-type'
import { createAdHocTextField } from '#/lib/sheet-local-data'

const meta = {
  title: 'Sheet/Column type and unit',
  component: SheetColumnType,
  args: {
    field: createAdHocTextField('Titre'),
    values: ['1.0', '5.0', '9.0'],
    onOpenChange: () => undefined,
    onApply: () => undefined,
  },
} satisfies Meta<typeof SheetColumnType>

export default meta

type Story = StoryObj<typeof meta>

export const Open: Story = {
  play: async () => {
    await expect(await screen.findByText('Column type and unit')).toBeTruthy()
  },
}
