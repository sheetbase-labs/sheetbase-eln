import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { Button } from '#/components/ui/button'
import { ListHeader } from '#/components/inventory/list'
import { Tabs } from '#/components/ui/tabs'

const meta = {
  title: 'UI/List header',
  component: ListHeader,
  parameters: { layout: 'fullscreen' },
  args: {
    title: 'Samples',
    actions: (
      <>
        <Button>Scan label</Button>
        <Button variant="primary">Register sample</Button>
      </>
    ),
  },
} satisfies Meta<typeof ListHeader>

export default meta

type Story = StoryObj<typeof meta>

export const RegistryList: Story = {}

export const WithSubtitle: Story = {
  args: {
    title: 'Inbox',
    subtitle: 'Everything waiting on you, across projects',
  },
}

export const WithTabs: Story = {
  args: {
    tabs: (
      <Tabs
        mode="url"
        label="Sample lists"
        value="instock"
        items={[
          {
            key: 'all',
            label: 'All',
            count: 1284,
            link: { to: '/samples', search: {} },
          },
          {
            key: 'instock',
            label: 'In stock',
            count: 412,
            link: { to: '/samples', search: { tab: 'instock' } },
          },
        ]}
      />
    ),
  },
}
