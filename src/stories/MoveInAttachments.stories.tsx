import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { AttachmentRows } from '#/components/move-in/attachment-rows'
import { Table, TableBody } from '#/components/ui/table'
import type { MoveAttachment } from '#/lib/move-in/attachments'

const attachments: MoveAttachment[] = [
  {
    id: 'notebook',
    name: 'cell-bank-notebook.eln',
    kind: 'notebooks',
    file: new File([new Uint8Array(1_600_000)], 'cell-bank-notebook.eln'),
    sha256: 'a'.repeat(64),
    rows: null,
    unreadable: null,
  },
  {
    id: 'plate-reads',
    name: 'plate-reads-2025.csv',
    kind: 'datafiles',
    file: new File(['Sample,OD600\n'], 'plate-reads-2025.csv'),
    sha256: 'b'.repeat(64),
    rows: 412,
    unreadable: null,
  },
]

const meta = {
  title: 'Settings/Move your lab in/Notebooks and data files',
  component: AttachmentRows,
  args: { attachments, check: null, firstNumber: 3 },
  render: (args) => (
    <Table>
      <TableBody>
        <AttachmentRows {...args} />
      </TableBody>
    </Table>
  ),
} satisfies Meta<typeof AttachmentRows>

export default meta

type Story = StoryObj<typeof meta>

export const NotChecked: Story = {}
