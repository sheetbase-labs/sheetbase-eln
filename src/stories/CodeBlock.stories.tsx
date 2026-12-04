import type { Meta, StoryObj } from '@storybook/tanstack-react'
import { CodeBlock } from '#/components/ui/code-block'

const meta = {
  title: 'UI/CodeBlock',
  component: CodeBlock,
  tags: ['autodocs'],
  args: {
    label: 'Transform statement',
    language: 'sql',
    code: 'select id, mean(value) as mean\nfrom input\nwhere n > 1\ngroup by id',
  },
} satisfies Meta<typeof CodeBlock>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const NoLanguage: Story = {
  args: { language: undefined, label: 'Server response' },
}

export const BoundedJson: Story = {
  args: {
    language: 'json',
    label: 'Technical result payload',
    maxHeight: 'sm',
    code: JSON.stringify(
      {
        kind: 'csv',
        rowCount: 3142,
        source: { kind: 's3_object', bucket: 'sheetbase-intake' },
        fileSha256:
          '9f2c1a4b7e8d05f36c1b9a8e7d6c5b4a39281f0e7d6c5b4a39281f0e7d6c5b4a',
      },
      null,
      2,
    ),
  },
}

export const LongLine: Story = {
  args: {
    label: 'Wide statement',
    code: `select '${'x'.repeat(240)}' as wide`,
  },
}

export const Empty: Story = { args: { code: '   ' } }

export const MarkupIsText: Story = {
  args: {
    label: 'Untrusted statement',
    code: "select '<script>alert(1)</script>' as {notJsx}",
  },
}
