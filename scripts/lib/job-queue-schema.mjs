import { PgBoss } from 'pg-boss'

export const JOB_QUEUE_SCHEMA = 'pgboss'

/**
 * Installs or upgrades the job queue's tables (pg-boss, in their own schema)
 * on the connection migrations use, so the web and worker processes never
 * race to change them. Then lets the app's own login use them, when that
 * login is a different role.
 *
 * @param {import('pg').Client} client a connection as the migrator role
 * @param {{ appRole?: string | null }} [options]
 */
export async function applyJobQueueSchema(client, options = {}) {
  const boss = new PgBoss({
    db: {
      executeSql: (text, values) => client.query(text, values),
    },
    schema: JOB_QUEUE_SCHEMA,
    migrate: true,
    createSchema: true,
    supervise: false,
    schedule: false,
    registerInstance: false,
    useListenNotify: false,
  })

  boss.on('error', () => {})
  await boss.start()
  const version = await boss.schemaVersion()
  await boss.stop({ graceful: false, close: false })

  const appRole = options.appRole

  if (appRole) {
    const { rows } = await client.query(
      'SELECT current_user AS me, EXISTS (SELECT 1 FROM pg_roles WHERE rolname = $1) AS present',
      [appRole],
    )

    if (rows[0].present && rows[0].me !== appRole) {
      const role = `"${appRole.replaceAll('"', '""')}"`
      const schema = `"${JOB_QUEUE_SCHEMA}"`

      for (const statement of [
        `GRANT USAGE, CREATE ON SCHEMA ${schema} TO ${role}`,
        `GRANT ALL ON ALL TABLES IN SCHEMA ${schema} TO ${role}`,
        `GRANT ALL ON ALL SEQUENCES IN SCHEMA ${schema} TO ${role}`,
        `GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA ${schema} TO ${role}`,
        `ALTER DEFAULT PRIVILEGES IN SCHEMA ${schema} GRANT ALL ON TABLES TO ${role}`,
        `ALTER DEFAULT PRIVILEGES IN SCHEMA ${schema} GRANT ALL ON SEQUENCES TO ${role}`,
        `ALTER DEFAULT PRIVILEGES IN SCHEMA ${schema} GRANT EXECUTE ON FUNCTIONS TO ${role}`,
      ]) {
        await client.query(statement)
      }
    }
  }

  return version
}

/** The login role in a postgres:// connection string, or null. */
export function roleFromConnectionString(connectionString) {
  if (!connectionString) return null

  try {
    const user = new URL(connectionString).username

    return user ? decodeURIComponent(user) : null
  } catch {
    return null
  }
}
