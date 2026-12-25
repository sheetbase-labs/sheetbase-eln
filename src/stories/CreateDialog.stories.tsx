import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { CreateDialog } from '#/components/ui/create-dialog'
import { Field, Input } from '#/components/ui/input'
import { Textarea } from '#/components/ui/textarea'

function Example({ pending = false }: { pending?: boolean }) {
  const [name, setName] = useState('')
  const [notes, setNotes] = useState('')
  const [tried, setTried] = useState(false)

  return (
    <CreateDialog
      open
      onOpenChange={() => {}}
      title="New protocol"
      submitLabel="Create protocol"
      pendingLabel="Creating…"
      pending={pending}
      onSubmit={() => setTried(true)}
    >
      <Field
        label="Name"
        required
        error={tried && !name.trim() ? 'Enter a name' : undefined}
      >
        <Input
          autoFocus
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
      <Field label="What it is for">
        <Textarea
          grow
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
        />
      </Field>
    </CreateDialog>
  )
}

const meta = {
  title: 'UI/Create dialog',
  component: CreateDialog,
  tags: ['autodocs'],
  render: () => <Example />,
  args: {
    open: true,
    onOpenChange: () => {},
    title: 'New protocol',
    submitLabel: 'Create protocol',
    onSubmit: () => {},
    children: null,
  },
} satisfies Meta<typeof CreateDialog>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Saving: Story = { render: () => <Example pending /> }
