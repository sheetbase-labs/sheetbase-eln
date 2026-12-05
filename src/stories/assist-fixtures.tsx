import { QueryClientProvider } from '@tanstack/react-query'

import { PageAiWorkspaceProvider } from '#/lib/use-page-ai'
import { screenQueryClient } from './screen-stories'

export const AI_WORKSPACE_ID = '0198d970-e266-4000-8000-0000000000a1'

export type PageAiState = 'live' | 'built-in' | 'off'

const READINESS = {
  live: {
    ready: true,
    mode: 'provider',
    profileId: 'workspace-model',
    dataClass: 'cloud',
  },
  'built-in': { ready: true, mode: 'built-in' },
  off: { ready: false, reason: 'disabled' },
} as const

export function withPageAi(
  state: PageAiState,
  extraData: Array<{ key: readonly unknown[]; value: unknown }> = [],
) {
  const client = screenQueryClient({
    data: [
      {
        key: ['ai-settings', AI_WORKSPACE_ID],
        value: { readiness: READINESS[state] },
      },
      ...extraData,
    ],
  })

  return (Story: () => React.ReactNode) => (
    <QueryClientProvider client={client}>
      <PageAiWorkspaceProvider value={AI_WORKSPACE_ID}>
        <Story />
      </PageAiWorkspaceProvider>
    </QueryClientProvider>
  )
}
