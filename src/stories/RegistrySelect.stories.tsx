import type { Meta, StoryObj } from '@storybook/tanstack-react'

import {
  NativeSelect,
  NativeSelectOptGroup,
  NativeSelectOption,
} from '#/components/reui/native-select'

const meta = {
  title: 'UI/Registry select',
  component: NativeSelect,
  tags: ['autodocs'],
  argTypes: {
    size: { control: 'inline-radio', options: ['sm', 'default'] },
  },
} satisfies Meta<typeof NativeSelect>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {
  render: (args) => (
    <NativeSelect {...args} aria-label="Rounding mode">
      <NativeSelectOption value="none">No rounding</NativeSelectOption>
      <NativeSelectOption value="sig">Significant figures</NativeSelectOption>
      <NativeSelectOption value="decimal">Decimal places</NativeSelectOption>
    </NativeSelect>
  ),
}

export const Sizes: Story = {
  render: () => (
    <div className="flex flex-col items-start gap-3">
      <NativeSelect size="sm" aria-label="Small">
        <NativeSelectOption value="a">Small · 32px</NativeSelectOption>
      </NativeSelect>
      <NativeSelect size="default" aria-label="Default">
        <NativeSelectOption value="a">Default · 36px</NativeSelectOption>
      </NativeSelect>
    </div>
  ),
}

export const GroupedOptions: Story = {
  render: () => (
    <NativeSelect defaultValue="exp-0142" aria-label="Record">
      <NativeSelectOptGroup label="Experiments">
        <NativeSelectOption value="exp-0142">EXP-0142</NativeSelectOption>
        <NativeSelectOption value="exp-0140">EXP-0140</NativeSelectOption>
      </NativeSelectOptGroup>
      <NativeSelectOptGroup label="Datasets">
        <NativeSelectOption value="ds-0311">DS-0311</NativeSelectOption>
        <NativeSelectOption value="ds-0310">DS-0310</NativeSelectOption>
      </NativeSelectOptGroup>
    </NativeSelect>
  ),
}

export const Disabled: Story = {
  render: () => (
    <NativeSelect disabled aria-label="Rounding mode">
      <NativeSelectOption value="none">No rounding</NativeSelectOption>
    </NativeSelect>
  ),
}

export const Invalid: Story = {
  render: () => (
    <NativeSelect aria-invalid aria-label="Rounding mode">
      <NativeSelectOption value="none">Choose a mode</NativeSelectOption>
    </NativeSelect>
  ),
}
