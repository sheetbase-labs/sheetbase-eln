import type { Meta, StoryObj } from '@storybook/tanstack-react'
import { expect, screen } from 'storybook/test'

import { SheetRenameColumn } from '#/components/sheet/sheet-rename-column'

const meta = {
  title: 'Sheet/Rename column',
  component: SheetRenameColumn,
  args: {
    label: 'Column 1',
    onOpenChange: () => undefined,
    onRename: () => undefined,
  },
} satisfies Meta<typeof SheetRenameColumn>

export default meta

type Story = StoryObj<typeof meta>

export const Open: Story = {
  play: async () => {
    await expect(await screen.findByDisplayValue('Column 1')).toBeTruthy()
  },
}
