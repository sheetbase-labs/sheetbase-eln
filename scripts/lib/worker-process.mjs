import { fork } from 'node:child_process'
import { fileURLToPath } from 'node:url'

// Captured before scripts/serve-production.mjs pauses intervals while idle:
// the supervisor must keep watching for activity when everything else sleeps.
const rawSetInterval = globalThis.setInterval
const rawClearInterval = globalThis.clearInterval

const WORKER_SCRIPT = fileURLToPath(
  new URL('../start-worker.mjs', import.meta.url),
)

/**
 * Where background work runs.
 * - `child` (default): a worker process this server starts and restarts.
 * - `inline`: inside the web server process (one process, as before).
 * - `external`: elsewhere, e.g. its own container running start-worker.mjs.
 * - `on-demand`: for small installs that pay for memory. The web server keeps
 *   the light sweeps and starts a worker process only when the job queue has
 *   work; the worker exits after a quiet spell.
 *
 * @param {Record<string, string | undefined>} env
 * @returns {'child' | 'inline' | 'external' | 'on-demand'}
 */
export function workerModeFromEnv(env = process.env) {
  const raw = env.SHEETBASE_WORKER

  return raw === 'inline' || raw === 'external' || raw === 'on-demand'
    ? raw
    : 'child'
}

/** @param {'child' | 'inline' | 'external' | 'on-demand'} mode */
export function webRoleForMode(mode) {
  if (mode === 'inline') return 'all'

  return mode === 'on-demand' ? 'sweeps' : 'web'
}

/** Wait before restarting a worker that exited: 1 s, doubling to 30 s. */
export function restartDelayMs(failuresInARow) {
  return Math.min(1_000 * 2 ** Math.max(failuresInARow - 1, 0), 30_000)
}

/**
 * Starts the worker process, restarts it if it stops, tells it when the
 * install goes idle or busy again, and stops it with the server.
 *
 * With `onDemand`, nothing starts until `wake()`, and a worker that exits
 * cleanly (it had no work) stays stopped until the next `wake()`.
 *
 * @param {{
 *   env?: Record<string, string | undefined>,
 *   log: (level: string, message: string, fields?: object) => void,
 *   idleGate?: { isIdle: () => boolean },
 *   spawn?: typeof fork,
 *   timers?: { setInterval: typeof setInterval, clearInterval: typeof clearInterval },
 *   onDemand?: boolean,
 * }} options
 */
export function superviseWorker({
  env = process.env,
  log,
  idleGate,
  spawn = fork,
  timers = { setInterval: rawSetInterval, clearInterval: rawClearInterval },
  onDemand = false,
}) {
  let child = null
  let stopping = false
  let failures = 0
  let startedAt = 0
  let restartTimer = null
  let lastIdle = false

  const start = () => {
    startedAt = Date.now()
    child = spawn(WORKER_SCRIPT, [], {
      env: { ...env, SHEETBASE_PROCESS_ROLE: onDemand ? 'jobs' : 'worker' },
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    })

    log('info', 'background worker started', { pid: child.pid })

    if (lastIdle) child.send({ type: 'idle', idle: true })

    child.once('exit', (code, signal) => {
      child = null

      if (stopping) return

      if (onDemand && code === 0) {
        failures = 0
        log('info', 'background worker stopped: no work left')

        return
      }

      // A worker that ran for a minute counts as healthy again.
      failures = Date.now() - startedAt > 60_000 ? 1 : failures + 1
      const delay = restartDelayMs(failures)
      log('warn', 'background worker stopped; restarting', {
        code,
        signal,
        restartInMs: delay,
      })
      restartTimer = setTimeout(() => {
        restartTimer = null
        start()
      }, delay)
    })
  }

  if (!onDemand) start()

  const idleWatch = idleGate
    ? timers.setInterval(() => {
        const idle = idleGate.isIdle()

        if (idle === lastIdle) return
        lastIdle = idle
        child?.send?.({ type: 'idle', idle })
      }, 5_000)
    : null

  idleWatch?.unref()

  return {
    /** Starts the worker if it is not running (and not waiting to restart). */
    wake() {
      if (child || restartTimer || stopping) return
      start()
    },
    /** Asks the worker to finish what it is running, then stops it. */
    stop(timeoutMs = 35_000) {
      stopping = true

      if (restartTimer) clearTimeout(restartTimer)

      if (idleWatch) timers.clearInterval(idleWatch)
      const running = child

      if (!running) return Promise.resolve()

      return new Promise((resolve) => {
        const kill = setTimeout(() => running.kill('SIGKILL'), timeoutMs)
        running.once('exit', () => {
          clearTimeout(kill)
          resolve()
        })
        running.kill('SIGTERM')
      })
    },
  }
}
