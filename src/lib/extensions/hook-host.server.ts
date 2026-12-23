import type { HookHost } from './data-runtime.server'
import { listExtensions } from './client'
import { performHostCall } from './host-route.server'
import { defaultReactionActDeps } from './reaction-acts.server'

// What a reaction may read from the app while it runs: its own store, lab
// lookups and a short list of read tools, as the person whose change set it
// off. Nothing here changes anything (see `readOnly` in performHostCall).
export function reactionReadHost(context: {
  workspaceId: string
  actorUserId: string
  extensionKey: string
  point: 'event-hooks' | 'record-hooks'
}): HookHost {
  return async (calls) => {
    const deps = await defaultReactionActDeps()
    const client = await deps.client(context.workspaceId, context.actorUserId)

    const install = (await listExtensions(client)).find(
      (row) => row.key === context.extensionKey,
    )

    const answers: Awaited<ReturnType<HookHost>> = []

    await calls.reduce(
      (previous, call) =>
        previous.then(async () => {
          if (!install) {
            answers.push({ ok: false, error: 'The plugin is not installed.' })

            return
          }

          const done = await performHostCall(deps, {
            workspaceId: context.workspaceId,
            userId: context.actorUserId,
            client,
            install,
            point: context.point,
            name: call.name,
            arguments: call.arguments,
            confirmed: false,
            readOnly: true,
          })

          answers.push(
            done.ok
              ? { ok: true, result: done.result }
              : { ok: false, error: done.message, code: done.code },
          )
        }),
      Promise.resolve(),
    )

    return answers
  }
}
