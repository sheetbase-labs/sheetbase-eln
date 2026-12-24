/**
 * Which part of Sheetbase this Node process runs.
 *
 * - `all`: pages, saves and background work in one process (development, and
 *   installs that set `SHEETBASE_WORKER=inline`).
 * - `web`: pages and saves only. Background work runs in a worker process,
 *   so a heavy job can never take the connections a page load or save needs.
 * - `worker`: background work only: sweeps, schedulers and the job queue.
 *
 * `scripts/start-prod.mjs` sets this for the processes it starts.
 */
export type ProcessRole = 'all' | 'web' | 'worker'

export function processRole(
  env: Record<string, string | undefined> = process.env,
): ProcessRole {
  const raw = env.SHEETBASE_PROCESS_ROLE

  return raw === 'web' || raw === 'worker' ? raw : 'all'
}

export function backgroundRunsHere(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return processRole(env) !== 'web'
}
