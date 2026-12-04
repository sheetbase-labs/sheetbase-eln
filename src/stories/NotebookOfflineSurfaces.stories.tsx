import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { NotebookOfflineSurfaces } from '#/components/offline/notebook-offline-surfaces'
import { OfflineEditsProvider } from '#/components/offline/offline-edits'
import { workspaceGeneralQueryKey } from '#/lib/workspace-general'
import { SCOPE, seededStore } from './offline-fixtures'

function client(offlineEditingAllowed: boolean | null) {
  const instance = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })

  if (offlineEditingAllowed !== null) {
    instance.setQueryData([...workspaceGeneralQueryKey, 'offline-gate'], {
      offlineEditingAllowed,
    })
  }

  return instance
}

const store = seededStore()

function withSetting(allowed: boolean | null) {
  return (Story: () => React.ReactNode) => (
    <QueryClientProvider client={client(allowed)}>
      <OfflineEditsProvider store={store} scope={SCOPE}>
        <Story />
      </OfflineEditsProvider>
    </QueryClientProvider>
  )
}

const meta = {
  title: 'Offline/Notebook surfaces',
  component: NotebookOfflineSurfaces,
  tags: ['autodocs'],
  parameters: { layout: 'fullscreen' },
  args: { store, scope: SCOPE },
} satisfies Meta<typeof NotebookOfflineSurfaces>

export default meta

type Story = StoryObj<typeof meta>

export const Allowed: Story = { decorators: [withSetting(true)] }

export const NotAllowed: Story = { decorators: [withSetting(false)] }

export const SettingUnknown: Story = { decorators: [withSetting(null)] }
