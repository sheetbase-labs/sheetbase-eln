import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { PageHeader } from '#/components/ui/layout'

const meta = {
  title: 'UI/Page header',
  component: PageHeader,
  parameters: { layout: 'fullscreen' },
  args: {
    trail: [
      { label: 'Projects', link: { to: '/projects' } },
      { label: 'LVV stability, 2–8 °C hold', mono: true },
    ],
    title: 'Experiments',
  },
} satisfies Meta<typeof PageHeader>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const WithMeta: Story = {
  args: {
    meta: (
      <>
        <span>18 experiments</span>
        <span>Updated 2 hours ago</span>
      </>
    ),
  },
}

export const NestedLevel: Story = {
  args: {
    title: 'ACME-01',
    titleLevel: 2,
    trail: [
      { label: 'Client portal', link: { to: '/' } },
      { label: 'ACME-01' },
    ],
  },
}

export const WithoutTrail: Story = {
  args: { trail: undefined, title: 'Foundations' },
}

export const ActionsInline: Story = {
  args: {
    trail: undefined,
    title: 'Scan a label',
    actionsInline: true,
    actions: <a href="#count">Count a freezer or box</a>,
  },
}
