import { latestMigrationVersion } from '#/lib/deployment-plan'

import { readJournal } from '../../scripts/lib/migrations.mjs'

export function bundledMigrationVersion(root = process.cwd()): string | null {
  try {
    return latestMigrationVersion(readJournal(`${root}/drizzle`)).version
  } catch {
    return null
  }
}
