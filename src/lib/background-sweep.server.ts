import { logger } from './logger'

const BOOT_DELAY_MS = 5_000

declare global {
  var __sheetbaseBackgroundSweepsStarted: Set<string> | undefined
}

function startedSweeps(): Set<string> {
  globalThis.__sheetbaseBackgroundSweepsStarted ??= new Set()

  return globalThis.__sheetbaseBackgroundSweepsStarted
}

function sweepsDisabled(): boolean {
  if (process.env.SHEETBASE_SCHEDULER_ENABLED === 'false') return true

  const inTest =
    process.env.NODE_ENV === 'test' || process.env.VITEST === 'true'

  return inTest && process.env.SHEETBASE_SCHEDULER_ENABLED !== 'true'
}

export interface BackgroundSweep {
  start: (tick: () => Promise<void>, intervalMs: number) => void

  stop: () => void
}

export function createBackgroundSweep(name: string): BackgroundSweep {
  let timer: ReturnType<typeof setInterval> | null = null
  let bootTimer: ReturnType<typeof setTimeout> | null = null
  // Owned by the in-flight promise so a stop/start cannot double-run a tick.
  let running = false

  return {
    start(tick, intervalMs) {
      if (typeof window !== 'undefined') return

      if (sweepsDisabled()) return

      if (startedSweeps().has(name)) return
      startedSweeps().add(name)

      const runTick = async () => {
        if (running) return

        running = true

        try {
          await tick()
        } catch (error) {
          logger.warn('background sweep failed', {
            name,
            error: error instanceof Error ? error.message : String(error),
          })
        } finally {
          running = false
        }
      }

      bootTimer = setTimeout(() => void runTick(), BOOT_DELAY_MS)
      bootTimer.unref()
      timer = setInterval(() => void runTick(), intervalMs)
      timer.unref()
    },

    stop() {
      if (bootTimer) {
        clearTimeout(bootTimer)
        bootTimer = null
      }

      if (timer) {
        clearInterval(timer)
        timer = null
      }

      startedSweeps().delete(name)
    },
  }
}
