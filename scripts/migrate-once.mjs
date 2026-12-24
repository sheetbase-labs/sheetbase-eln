import { config } from 'dotenv'
import { Client } from 'pg'

import {
  applyJobQueueSchema,
  roleFromConnectionString,
} from './lib/job-queue-schema.mjs'
import { applyMigrations } from './lib/migrations.mjs'

config({ path: ['.env.local', '.env'], quiet: true })

const MIGRATION_LOCK_KEY = 7421834490123457n

const connectionString =
  process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL

if (!connectionString) {
  process.stderr.write(
    JSON.stringify({
      level: 'error',
      message:
        'MIGRATION_DATABASE_URL (or DATABASE_URL) is required to run migrations',
    }) + '\n',
  )
  process.exit(1)
}

const client = new Client({ connectionString })

try {
  await client.connect()

  const authority = await client.query(
    `SELECT current_user AS role, pg_get_userbyid(datdba) AS owner
     FROM pg_database WHERE datname = current_database()`,
  )

  if (
    authority.rows[0].role !== 'migrator' ||
    authority.rows[0].owner !== 'migrator'
  ) {
    throw new Error('Migrations require the migrator role and database owner')
  }

  await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY])

  await client.query(
    `SELECT set_config('sheetbase.sheet_instance_write', 'rpc-v1', false)`,
  )
  await applyMigrations(client, './drizzle')

  const jobQueueVersion = await applyJobQueueSchema(client, {
    appRole: roleFromConnectionString(process.env.DATABASE_URL),
  })

  await client.query(`NOTIFY pgrst, 'reload schema'`)
  process.stdout.write(
    JSON.stringify({
      level: 'info',
      message: 'migrations applied under advisory lock',
      jobQueueVersion,
    }) + '\n',
  )
} finally {
  await client
    .query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY])
    .catch(() => undefined)
  await client.end().catch(() => undefined)
}
