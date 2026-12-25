import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { Field } from '#/components/ui/input'
import { DateTimeField, TimeField } from '#/components/ui/time-field'

function Time({ initial = '09:30' }: { initial?: string }) {
  const [value, setValue] = useState(initial)

  return (
    <Field label="From" className="w-40">
      <TimeField label="From" value={value} onChange={setValue} />
    </Field>
  )
}

function DateAndTime() {
  const [value, setValue] = useState('2026-09-25T09:30')

  return (
    <Field label="Collected" className="w-80">
      <DateTimeField label="Collected" value={value} onChange={setValue} />
    </Field>
  )
}

const meta = {
  title: 'UI/Time field',
  component: TimeField,
  tags: ['autodocs'],
  args: { label: 'From', value: '09:30', onChange: () => {} },
} satisfies Meta<typeof TimeField>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = { render: () => <Time /> }

export const Empty: Story = { render: () => <Time initial="" /> }

export const WithDate: Story = { render: () => <DateAndTime /> }
