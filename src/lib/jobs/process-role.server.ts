/**
 * Which part of Sheetbase this Node process runs.
 *
 * - `all`: pages, saves and background work in one process (development, and
 *   installs that set `SHEETBASE_WORKER=inline`).
 * - `web`: pages and saves only. Background work runs in a worker process,
 *   so a heavy job can never take the connections a page load or save needs.
 * - `worker`: background work only: sweeps, schedulers and the job queue.
 * - `sweeps` and `jobs`: a small install whose worker only runs when needed
 *   (`SHEETBASE_WORKER=on-demand`). The web server (`sweeps`) keeps the light
 *   sweeps and queues timed jobs; a `jobs` worker starts when the queue has
 *   work, runs it, and exits after a quiet spell.
 *
 * `scripts/serve-production.mjs` sets this for the processes it starts.
 */
export type ProcessRole = 'all' | 'web' | 'worker' | 'sweeps' | 'jobs'

const ROLES: readonly ProcessRole[] = ['all', 'web', 'worker', 'sweeps', 'jobs']

function isRole(raw: string | undefined): raw is ProcessRole {
  return ROLES.some((role) => role === raw)
}

export function processRole(
  env: Record<string, string | undefined> = process.env,
): ProcessRole {
  const raw = env.SHEETBASE_PROCESS_ROLE

  return isRole(raw) ? raw : 'all'
}

/** Whether this process runs the sweeps and schedulers. */
export function sweepsRunHere(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const role = processRole(env)

  return role === 'all' || role === 'worker' || role === 'sweeps'
}

/** Whether this process claims and runs queued jobs. */
export function jobsRunHere(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const role = processRole(env)

  return role === 'all' || role === 'worker' || role === 'jobs'
}
