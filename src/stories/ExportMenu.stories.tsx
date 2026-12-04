import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { ExportMenu } from '#/components/export/export-menu'

const meta = {
  title: 'Data/Export menu',
  component: ExportMenu,
  tags: ['autodocs'],
  args: { path: '/api/export/dataset/dataset-1' },
} satisfies Meta<typeof ExportMenu>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const WithExtraItems: Story = {
  args: {
    formats: [
      { format: 'csv', label: 'CSV' },
      { format: 'xlsx', label: 'Excel workbook' },
    ],
    extraItems: [{ format: 'evidence', label: 'Evidence package' }],
    label: 'Download',
  },
}
