import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { ESignDialog } from '#/components/notebook/e-sign-dialog'

const meta = {
  title: 'Notebook/E-sign dialog',
  component: ESignDialog,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="p-6">
        <Story />
      </div>
    ),
  ],
  args: {
    open: true,
    onOpenChange: () => {},
    title: 'Sign this revision',
    description: 'Approving records your signature against revision 4.',
    signingAs: 'Ava Chen',
    subject: {
      revisionId: '0198d970-e266-4000-8000-000000000071',
      digest: '4c9620bbd4f931955d4d42820a77fa9d',
    },
    meanings: ['reviewed', 'reviewed-and-approved', 'witnessed'],
    onSubmit: () => {},
  },
} satisfies Meta<typeof ESignDialog>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const InitialMeaning: Story = {
  args: { initialMeaning: 'witnessed' },
}

export const NoConfirmation: Story = { args: { requireConfirmation: false } }

export const Busy: Story = { args: { busy: true } }

export const ErrorMessage: Story = {
  args: { errorMessage: 'The password does not match the signed-in account.' },
}

export const Blocked: Story = {
  args: {
    blocked: (
      <p className="text-sm text-fg-muted">
        You cannot sign your own submission. A reviewer must countersign it.
      </p>
    ),
    meanings: [],
  },
}

export const MissingDigest: Story = {
  args: { subject: { revisionId: '0198d970-e266-4000-8000-000000000071' } },
}

export const CustomSubmitLabel: Story = {
  args: { submitLabel: 'Countersign' },
}
