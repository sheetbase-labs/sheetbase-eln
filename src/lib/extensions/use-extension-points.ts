import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'

import { sciDataClient } from '#/lib/chart-data'
import { extensionQueryKeys, listExtensions } from './client'
import { runPluginOperation } from './run-client'
import type { PluginHookBody } from './run-client'
import { resolveRunnerPoints } from './runner-points'
import type { ResolvedRunnerPoints } from './runner-points'

export interface ExtensionPointsState {
  points: ResolvedRunnerPoints
  ready: boolean
}

type PluginOperationInput = Extract<
  PluginHookBody,
  { kind: 'operation' }
>['input']

export interface PluginRunAnswer {
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- the keys are the plugin's own declared outputs, which this app cannot name; they are read by field name and narrowed at each use.
  output: Record<string, unknown>
  durationMs: number
}

export function useExtensionPoints(): ResolvedRunnerPoints {
  return useExtensionPointsState().points
}

export function useExtensionPointsState(): ExtensionPointsState {
  const installs = useQuery({
    queryKey: [...extensionQueryKeys.extensions, 'points'],
    queryFn: () => listExtensions(sciDataClient),
    staleTime: 30_000,
    retry: false,
  })

  const points = useMemo(
    () => resolveRunnerPoints(installs.data ?? []),
    [installs.data],
  )

  return { points, ready: !installs.isPending }
}

const runFailureBody = z.object({ error: z.string().optional() })

async function runFailure(response: Response): Promise<Error> {
  const body = runFailureBody.safeParse(await response.json().catch(() => null))

  return new Error(
    (body.success ? body.data.error : undefined) ?? 'The plugin could not run.',
  )
}

export async function runPluginCallable(args: {
  extensionKey: string
  itemId: string
  input: PluginOperationInput
}): Promise<PluginRunAnswer> {
  return runPluginOperation<PluginRunAnswer>(
    {
      extensionKey: args.extensionKey,
      operationId: args.itemId,
      input: args.input,
    },
    async () => true,
    'The plugin could not run.',
  )
}

export { runFailure }
