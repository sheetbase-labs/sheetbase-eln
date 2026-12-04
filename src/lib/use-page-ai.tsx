import { createContext, useContext } from 'react'
import {
  QueryClient,
  QueryClientContext,
  useQuery,
} from '@tanstack/react-query'

import type { PageAiInput, PageAiResult } from './page-ai'

let idleClient: QueryClient | null = null

function getIdleClient(): QueryClient {
  idleClient ??= new QueryClient()

  return idleClient
}

const WorkspaceIdContext = createContext<string | null>(null)

export const PageAiWorkspaceProvider = WorkspaceIdContext.Provider

export interface PageAi {
  available: boolean

  live: boolean
  workspaceId: string | null
  run: (
    input: Omit<
      PageAiInput,
      'workspaceId' | 'objectRefs' | 'instruction' | 'text'
    > &
      Partial<Pick<PageAiInput, 'objectRefs' | 'instruction' | 'text'>>,
  ) => Promise<PageAiResult>
}

export function usePageAi(): PageAi {
  const workspaceId = useContext(WorkspaceIdContext)
  const client = useContext(QueryClientContext) ?? getIdleClient()

  const settings = useQuery(
    {
      queryKey: ['ai-settings', workspaceId],
      queryFn: async () => {
        const { getAiSettingsFn } = await import('#/lib/ai-settings-actions')

        return getAiSettingsFn({ data: { workspaceId: workspaceId ?? '' } })
      },
      enabled: Boolean(workspaceId),
    },
    client,
  )

  const data = settings.data
  const ready = Boolean(workspaceId) && data?.readiness.ready === true
  const available = ready

  return {
    available,
    live: ready && data.readiness.ready && data.readiness.mode === 'provider',
    workspaceId,
    run: async (input) => {
      const { runPageAiFn } = await import('#/lib/assistant-actions')

      return runPageAiFn({
        data: {
          instruction: '',
          text: '',
          objectRefs: [],
          ...input,
          workspaceId: workspaceId ?? '',
        },
      })
    },
  }
}
