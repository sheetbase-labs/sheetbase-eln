import { logger } from '../logger'

// A plugin's Python packages install in the background, and an indexed search
// provider (Chemistry's structure search) finds nothing until its records are
// indexed. Records saved before the packages were ready (a seeded demo, or a
// runner that was redeployed and lost its environments) are indexed here, once
// the packages are ready, so nobody has to run a reindex by hand.

export interface EnvironmentWatchDeps {
  /** Asks the runner and saves the new state; returns the state now. */
  refresh: (workspaceId: string, extensionId: string) => Promise<string | null>
  reindex: (workspaceId: string, extensionId: string) => Promise<void>
  wait: (ms: number) => Promise<void>
  everyMs?: number
  maxTries?: number
}

const watching = new Set<string>()

export async function watchEnvironment(
  workspaceId: string,
  extensionId: string,
  deps: EnvironmentWatchDeps,
): Promise<void> {
  const key = `${workspaceId}:${extensionId}`

  if (watching.has(key)) return
  watching.add(key)
  try {
    for (let tries = 0; tries < (deps.maxTries ?? 90); tries++) {
      await deps.wait(deps.everyMs ?? 20_000)

      const state = await deps
        .refresh(workspaceId, extensionId)
        .catch(() => null)

      // `ready` has already queued the reindex through afterEnvironmentSaved.
      if (state === 'ready' || state === 'failed' || state === 'none') return
    }
  } finally {
    watching.delete(key)
  }
}

/** Called whenever a plugin's environment state is saved. */
export function afterEnvironmentSaved(
  state: string,
  workspaceId: string,
  extensionId: string,
  deps: {
    watch: (workspaceId: string, extensionId: string) => Promise<void>
    reindex: (workspaceId: string, extensionId: string) => Promise<void>
  },
): void {
  if (state === 'building')
    void deps.watch(workspaceId, extensionId).catch(() => undefined)
  if (state === 'ready')
    void deps.reindex(workspaceId, extensionId).catch((error: unknown) =>
      logger.warn('plugin reindex after install failed', {
        error: error instanceof Error ? error.message : String(error),
      }),
    )
}
