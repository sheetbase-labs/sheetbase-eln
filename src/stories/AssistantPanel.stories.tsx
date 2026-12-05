import { useEffect } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { AssistantPanel } from '#/components/assist/assistant-panel'
import { openAssistant } from '#/lib/assistant-context'
import { AI_WORKSPACE_ID } from './assist-fixtures'
import { screenQueryClient, screenRoutes } from './screen-stories'

const WORKSPACE_ID = AI_WORKSPACE_ID.slice(0, -2) + 'd1'
const READY_WORKSPACE_ID = AI_WORKSPACE_ID.slice(0, -2) + 'd2'

const client = screenQueryClient({
  data: [
    {
      key: ['ai-settings', WORKSPACE_ID],
      value: { readiness: { ready: false, reason: 'disabled' } },
    },
    {
      key: ['ai-settings', READY_WORKSPACE_ID],
      value: {
        readiness: {
          ready: true,
          mode: 'provider',
          profileId: 'workspace-model',
          dataClass: 'cloud',
        },
      },
    },
  ],
})

function OpenOnMount() {
  useEffect(() => {
    openAssistant()
  }, [])

  return null
}

const meta = {
  title: 'Assistant/Panel',
  component: AssistantPanel,
  tags: ['autodocs'],
  parameters: {
    layout: 'fullscreen',
    tanstack: { router: { route: screenRoutes('/'), path: '/' } },
  },
  args: { workspaceId: WORKSPACE_ID, role: 'owner' },
  decorators: [
    (Story) => (
      <QueryClientProvider client={client}>
        <div className="h-[560px] p-6 text-body text-fg-muted">
          A page. Press ⌘J (or Ctrl+J) to open the assistant.
        </div>
        <Story />
      </QueryClientProvider>
    ),
  ],
} satisfies Meta<typeof AssistantPanel>

export default meta

type Story = StoryObj<typeof meta>

export const Closed: Story = {}

export const Open: Story = {
  render: (args) => (
    <>
      <AssistantPanel {...args} />
      {/* After the panel, so its listener is in place when this fires. */}
      <OpenOnMount />
    </>
  ),
}

export const OpenReady: Story = {
  args: { workspaceId: READY_WORKSPACE_ID },
  render: (args) => (
    <>
      <AssistantPanel {...args} />
      {/* After the panel, so its listener is in place when this fires. */}
      <OpenOnMount />
    </>
  ),
}

export const NoWorkspace: Story = { args: { workspaceId: null } }
