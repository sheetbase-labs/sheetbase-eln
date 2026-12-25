import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { SettingsDetail } from '#/components/settings/settings-detail'
import { Field, Input } from '#/components/ui/input'

const meta = {
  title: 'Settings/Detail panel',
  component: SettingsDetail,
  tags: ['autodocs'],
  args: { label: 'Unit details', onClose: () => {}, children: null },
} satisfies Meta<typeof SettingsDetail>

export default meta

type Story = StoryObj<typeof meta>

/** An item is picked, so its form shows beside the list. */
export const Picked: Story = {
  args: {
    children: (
      <Field label="Symbol">
        <Input defaultValue="vial" />
      </Field>
    ),
  },
}

/** Nothing is picked, so there is no panel. */
export const NothingPicked: Story = {}
