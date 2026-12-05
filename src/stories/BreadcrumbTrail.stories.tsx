import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { Breadcrumb } from '#/components/ui/breadcrumb'

const meta = {
  title: 'UI/Breadcrumb trail',
  component: Breadcrumb,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof Breadcrumb>

export default meta

type Story = StoryObj<typeof meta>

export const OneCrumb: Story = {
  args: { trail: [{ label: 'Models' }] },
}

export const SectionAndIdentifier: Story = {
  args: {
    trail: [
      { label: 'Projects', link: { to: '/projects' } },
      { label: 'PROJ-0007', mono: true },
    ],
  },
}

export const ThreeLevels: Story = {
  args: {
    trail: [
      { label: 'Models', link: { to: '/models' } },
      {
        label: 'Clarification run',
        link: { to: '/models/$modelId', params: { modelId: 'clarification' } },
      },
      { label: 'Draft' },
    ],
  },
}
