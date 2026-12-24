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
 *
 * @param {Record<string, string | undefined>} env
 * @returns {'child' | 'inline' | 'external'}
 */
export function workerModeFromEnv(env = process.env) {
  const raw = env.SHEETBASE_WORKER

  return raw === 'inline' || raw === 'external' ? raw : 'child'
}

/** @param {'child' | 'inline' | 'external'} mode */
export function webRoleForMode(mode) {
  return mode === 'inline' ? 'all' : 'web'
}

/** Wait before restarting a worker that exited: 1 s, doubling to 30 s. */
export function restartDelayMs(failuresInARow) {
  return Math.min(1_000 * 2 ** Math.max(failuresInARow - 1, 0), 30_000)
}

/**
 * Starts the worker process, restarts it if it stops, tells it when the
 * install goes idle or busy again, and stops it with the server.
 *
 * @param {{
 *   env?: Record<string, string | undefined>,
 *   log: (level: string, message: string, fields?: object) => void,
 *   idleGate?: { isIdle: () => boolean },
 *   spawn?: typeof fork,
 *   timers?: { setInterval: typeof setInterval, clearInterval: typeof clearInterval },
 * }} options
 */
export function superviseWorker({
  env = process.env,
  log,
  idleGate,
  spawn = fork,
  timers = { setInterval: rawSetInterval, clearInterval: rawClearInterval },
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
      env: { ...env, SHEETBASE_PROCESS_ROLE: 'worker' },
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    })

    log('info', 'background worker started', { pid: child.pid })

    if (lastIdle) child.send({ type: 'idle', idle: true })

    child.once('exit', (code, signal) => {
      child = null

      if (stopping) return

      // A worker that ran for a minute counts as healthy again.
      failures = Date.now() - startedAt > 60_000 ? 1 : failures + 1
      const delay = restartDelayMs(failures)
      log('warn', 'background worker stopped; restarting', {
        code,
        signal,
        restartInMs: delay,
      })
      restartTimer = setTimeout(start, delay)
    })
  }

  start()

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
