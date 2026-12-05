import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { Button } from '#/components/ui/button'
import { Toaster, toast } from '#/components/ui/sonner'

const meta = {
  title: 'UI/Sonner',
  component: Toaster,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
} satisfies Meta<typeof Toaster>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {
  render: () => (
    <>
      <Toaster />
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={() => toast('Calibration recorded')}>
          Record a calibration
        </Button>
        <Button
          onClick={() =>
            toast.error('Could not record the calibration', {
              description: 'The database refused it.',
            })
          }
        >
          Fail one
        </Button>
      </div>
    </>
  ),
}

export const WithUndo: Story = {
  render: () => (
    <>
      <Toaster />
      <Button
        onClick={() =>
          toast('Sample withdrawn', {
            action: { label: 'Undo', onClick: () => {} },
          })
        }
      >
        Withdraw a sample
      </Button>
    </>
  ),
}

export const FailureWithReason: Story = {
  render: () => (
    <>
      <Toaster />
      <Button
        onClick={() =>
          toast.error('Import failed', {
            description: 'Two rows contain duplicate sample identifiers.',
          })
        }
      >
        Import a file with two bad rows
      </Button>
    </>
  ),
}
