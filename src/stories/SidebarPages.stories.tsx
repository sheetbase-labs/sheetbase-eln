import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { SidebarPagesPanel } from '#/components/settings/sidebar-pages-panel'
import { sidebarPagesQueryKey } from '#/lib/sidebar-pages'
import { screenQueryClient, screenRoutes } from './screen-stories'

const meta = {
  title: 'Settings/Lab setup/Sidebar',
  parameters: {
    layout: 'fullscreen',
    tanstack: {
      router: {
        route: screenRoutes('/settings/lab/sidebar'),
        path: '/settings/lab/sidebar',
      },
    },
  },
} satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

const hiddenClient = screenQueryClient({
  data: [
    {
      key: sidebarPagesQueryKey('ws-1'),
      value: ['shipments', 'incidents', 'pipelines'],
    },
  ],
})

export const SomePagesHidden: Story = {
  render: () => (
    <QueryClientProvider client={hiddenClient}>
      <div className="w-[900px] max-w-full">
        <SidebarPagesPanel workspaceId="ws-1" canManage />
      </div>
    </QueryClientProvider>
  ),
}

const viewClient = screenQueryClient({
  data: [{ key: sidebarPagesQueryKey('ws-1'), value: [] }],
})

export const ViewOnly: Story = {
  render: () => (
    <QueryClientProvider client={viewClient}>
      <div className="w-[900px] max-w-full">
        <SidebarPagesPanel workspaceId="ws-1" canManage={false} />
      </div>
    </QueryClientProvider>
  ),
}
