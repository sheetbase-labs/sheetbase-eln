import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { CameraScanner } from '#/components/scan/camera-scanner'

function Harness({
  initialValue = '',
  busy = false,
}: {
  initialValue?: string
  busy?: boolean
}) {
  const [value, setValue] = useState(initialValue)

  return (
    <CameraScanner
      value={value}
      onValueChange={setValue}
      onScan={() => {}}
      busy={busy}
    />
  )
}

const meta = {
  title: 'Scan/Camera scanner',
  component: CameraScanner,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="w-[420px] max-w-full">
        <Story />
      </div>
    ),
  ],
  args: { value: '', onValueChange: () => {}, onScan: () => {} },
} satisfies Meta<typeof CameraScanner>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const TypedIdentifier: Story = {
  render: () => <Harness initialValue="SMP-0001" />,
}

export const Resolving: Story = {
  render: () => <Harness initialValue="SMP-0001" busy />,
}

export const WithResultPanel: Story = {
  render: () => (
    <CameraScanner value="" onValueChange={() => {}} onScan={() => {}}>
      <div className="rounded-md border border-dashed border-border p-3">
        <p className="text-xs font-medium text-fg">SMP-0001 · Human plasma</p>
        <p className="text-xs text-fg-muted">
          Last read by camera at 14:03 · 2.4 mL remaining
        </p>
      </div>
    </CameraScanner>
  ),
}

export const Narrow: Story = {
  render: () => (
    <div className="w-[320px]">
      <Harness initialValue="SMP-0001" />
    </div>
  ),
}
