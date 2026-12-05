import { z } from 'zod'

import type { DataClient } from '../data-client'
import type { ExtensionWire } from './client'
import type { HostCall, HostCallOutcome } from './host-route.server'
import { invokeExtension } from './runtime.server'
import type {
  ExtensionRuntimeDeps,
  HostAnswer,
  InvokeArgs,
  InvokeResult,
} from './runtime.server'

export interface HostBridge {
  workspaceId: string
  userId: string

  client: () => Promise<DataClient>

  approve: 'all' | 'none' | ReadonlySet<number>

  hostResults?: HostAnswer[]

  perform?: (
    deps: { runtime: Pick<ExtensionRuntimeDeps, 'audit'> },
    call: HostCall,
  ) => Promise<HostCallOutcome>
  install?: (key: string) => Promise<ExtensionWire | undefined>
}

export interface HostConfirmation {
  index: number
  name: string
  action: string | null
  summary: string | null
}

export type HostInvokeOutcome =
  | { kind: 'done'; result: InvokeResult }
  | { kind: 'confirm'; confirm: HostConfirmation; hostResults: HostAnswer[] }

export async function invokeWithHostCalls(
  args: Omit<InvokeArgs, 'hostResults'>,
  bridge: HostBridge,
  deps?: ExtensionRuntimeDeps,
): Promise<HostInvokeOutcome> {
  const results: HostAnswer[] = [...(bridge.hostResults ?? [])]
  const invoke = deps?.invoke ?? invokeExtension

  for (;;) {
    const result = await invoke({ ...args, hostResults: results }, deps)

    if (!result.hostCalls) return { kind: 'done', result }

    const perform =
      bridge.perform ?? (await import('./host-route.server')).performHostCall

    const runtime = deps ?? (await import('./runtime.server')).defaultDeps()

    const install = await (
      bridge.install ??
      (async (key: string) =>
        (
          await (await import('./client')).listExtensions(await bridge.client())
        ).find((row) => row.key === key))
    )(args.extensionKey)

    if (!install) throw new Error('That plugin is no longer installed.')

    for (const call of result.hostCalls) {
      const index = results.length

      const done = await perform(
        { runtime },
        {
          workspaceId: bridge.workspaceId,
          userId: bridge.userId,
          client: await bridge.client(),
          install,
          point: 'operations',
          name: call.name,
          arguments: call.arguments,
          confirmed:
            bridge.approve === 'all' ||
            (bridge.approve !== 'none' && bridge.approve.has(index)),
        },
      )

      if (!done.ok && done.code === 'confirmation_needed')
        return {
          kind: 'confirm',
          confirm: {
            index,
            name: call.name,
            action: z
              .string()
              .nullable()
              .catch(null)
              .parse(call.arguments.action),
            summary: done.summary ?? null,
          },
          hostResults: results,
        }
      results.push(
        done.ok
          ? { ok: true, result: done.result }
          : { ok: false, error: done.message, code: done.code },
      )
    }
  }
}

export async function personClient(
  workspaceId: string,
  userId: string,
): Promise<DataClient> {
  const [{ env }, { mintPostgrestToken }, execution] = await Promise.all([
    import('#/env.server'),
    import('#/lib/postgrest-token'),
    import('../connectors/enterprise/execution.server'),
  ])

  const token = await mintPostgrestToken(env.PGRST_JWT_SECRET, {
    userId,
    workspaceId,
    sessionId: 'plugin-run',
    ttlSeconds: 600,
  })

  return execution.createServerDataClient(token)
}
