import { catalogued } from './define'
import type { CataloguedJob } from './define'
import { pluginReindexJob } from '#/lib/extensions/reindex-job.server'
import { lakeRefreshJob } from '#/lib/lake/lake-scheduler.server'
import { reagentExpiryJob } from '#/lib/reagent-expiry.server'
import { workspaceBackupJob } from '#/lib/workspace-export/backup-job.server'

/**
 * Every job the worker runs. A feature can also keep its jobs beside it in
 * `src/features/<name>/jobs.server.ts`, exporting `jobs` (each wrapped in `catalogued`).
 */
const libraryJobs: readonly CataloguedJob[] = [
  catalogued(reagentExpiryJob),
  catalogued(lakeRefreshJob),
  catalogued(pluginReindexJob),
  catalogued(workspaceBackupJob),
]

const featureModules = import.meta.glob<{
  jobs: readonly CataloguedJob[]
}>('/src/features/*/jobs.server.ts', { eager: true })

export function jobCatalogue(): readonly CataloguedJob[] {
  const all = [
    ...libraryJobs,
    ...Object.values(featureModules).flatMap((module) => module.jobs),
  ]

  const seen = new Set<string>()

  for (const job of all) {
    if (seen.has(job.name)) throw new Error(`two jobs are named "${job.name}"`)
    seen.add(job.name)
  }

  return all
}
