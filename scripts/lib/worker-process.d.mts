import type { fork } from 'node:child_process'

export type WorkerMode = 'child' | 'inline' | 'external' | 'on-demand'

export function workerModeFromEnv(
  env?: Record<string, string | undefined>,
): WorkerMode

export function webRoleForMode(mode: WorkerMode): 'all' | 'web' | 'sweeps'

export function restartDelayMs(failuresInARow: number): number

export function superviseWorker(options: {
  env?: Record<string, string | undefined>
  log: (
    level: 'info' | 'warn' | 'error',
    message: string,
    fields?: Record<string, string | number | null>,
  ) => void
  idleGate?: { isIdle: () => boolean }
  spawn?: typeof fork
  timers?: {
    setInterval: typeof setInterval
    clearInterval: typeof clearInterval
  }
  onDemand?: boolean
}): { wake: () => void; stop: (timeoutMs?: number) => Promise<void> }
