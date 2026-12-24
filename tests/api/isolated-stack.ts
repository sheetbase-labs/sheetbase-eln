import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { Client } from 'pg'

import {
  applyMigrations,
  readMigrations,
} from '../../scripts/lib/migrations.mjs'

function localUrl(name: string): URL {
  const url = new URL(process.env[name] ?? '')
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  )
    throw new Error(`API tests require a loopback ${name}`)
  return url
}

async function freePort(): Promise<number> {
  const server = createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('No TCP port')
  const port = address.port
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  )
  return port
}

const TEMPLATE_DATABASE = 'sheetbase_api_template'

function migrationsHash(): string {
  const hash = createHash('sha256')
  for (const migration of readMigrations('drizzle')) hash.update(migration.hash)
  return hash.digest('hex')
}

async function cloneTemplate(
  admin: Client,
  migrationUrl: URL,
  database: string,
) {
  const wanted = migrationsHash()
  await admin.query('select pg_advisory_lock(918273646)')
  try {
    const template = new URL(migrationUrl)
    template.pathname = `/${TEMPLATE_DATABASE}`
    const probe = new Client({ connectionString: template.toString() })
    const marker = await probe
      .connect()
      .then(() =>
        probe
          .query<{ hash: string }>(
            'select hash from public.api_template_meta limit 1',
          )
          .then((result) => result.rows[0]?.hash),
      )
      .catch(() => undefined)

    await probe.end().catch(() => undefined)
    if (marker !== wanted) await buildTemplate(admin, template, wanted)

    await admin.query(
      `CREATE DATABASE ${database} TEMPLATE ${TEMPLATE_DATABASE} OWNER migrator`,
    )
  } finally {
    await admin.query('select pg_advisory_unlock(918273646)').catch(() => {})
  }
}

async function buildTemplate(admin: Client, template: URL, wanted: string) {
  await admin.query(`DROP DATABASE IF EXISTS ${TEMPLATE_DATABASE} WITH (FORCE)`)
  await admin.query(`CREATE DATABASE ${TEMPLATE_DATABASE} OWNER migrator`)
  const db = new Client({ connectionString: template.toString() })
  await db.connect()
  try {
    await db.query(
      "SELECT set_config('sheetbase.sheet_instance_write','rpc-v1',false)",
    )
    await applyMigrations(db, 'drizzle')
    await db.query('create table public.api_template_meta(hash text not null)')
    await db.query('insert into public.api_template_meta(hash) values($1)', [
      wanted,
    ])
  } finally {
    await db.end()
  }
}

export async function startApiTestStack() {
  if (
    !['development', 'test'].includes(
      process.env.SHEETBASE_ENV ?? 'development',
    )
  )
    throw new Error('API tests cannot run in a shared deployment environment')
  const adminUrl = localUrl('DATABASE_URL')
  const migrationUrl = localUrl('MIGRATION_DATABASE_URL')
  const formulaUrl = localUrl('FORMULA_DATABASE_URL')
  const sandboxUrl = process.env.PIPELINE_SANDBOX_DATABASE_URL
    ? localUrl('PIPELINE_SANDBOX_DATABASE_URL')
    : undefined
  if (
    [migrationUrl, formulaUrl, sandboxUrl].some(
      (url) => url && url.host !== adminUrl.host,
    )
  )
    throw new Error('API test roles must use the same local PostgreSQL cluster')
  const actorUrl = new URL(process.env.PGRST_DB_URI ?? '')
  if (
    actorUrl.username !== 'authenticator' ||
    migrationUrl.username !== 'migrator'
  )
    throw new Error(
      'API tests require the real authenticator and migrator roles',
    )

  actorUrl.host = adminUrl.host
  const database = `sheetbase_api_${randomUUID().replaceAll('-', '')}`
  adminUrl.pathname = '/postgres'
  const admin = new Client({ connectionString: adminUrl.toString() })
  await admin.connect()
  try {
    await cloneTemplate(admin, migrationUrl, database)
  } catch (error) {
    await admin.end()
    throw error
  }
  let postgrest: ReturnType<typeof spawn> | undefined
  const stop = async () => {
    try {
      if (
        postgrest &&
        postgrest.pid !== undefined &&
        postgrest.exitCode === null &&
        postgrest.signalCode === null
      ) {
        const exited = once(postgrest, 'exit')
        postgrest.kill('SIGTERM')
        await exited
      }

      for (let attempt = 0; attempt < 150; attempt++) {
        const connections = await admin.query<{ count: number }>(
          'SELECT count(*)::int count FROM pg_stat_activity WHERE datname=$1',
          [database],
        )
        if (connections.rows[0].count === 0) break
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
      await admin.query(`DROP DATABASE ${database}`)
    } finally {
      await admin.end()
    }
  }
  try {
    for (const [key, url] of [
      ['DATABASE_URL', adminUrl],
      ['MIGRATION_DATABASE_URL', migrationUrl],
      ['FORMULA_DATABASE_URL', formulaUrl],
      ['PGRST_DB_URI', actorUrl],
    ] as const) {
      url.pathname = `/${database}`
      process.env[key] = url.toString()
    }
    if (sandboxUrl) {
      sandboxUrl.pathname = `/${database}`
      process.env.PIPELINE_SANDBOX_DATABASE_URL = sandboxUrl.toString()
    }
    process.env.SHEETBASE_ENV = 'test'
    process.env.SHEETBASE_DEV_AUTH_FREE = 'false'
    // A port that was free a moment ago can be taken by another test file's
    // PostgREST before this one binds it (files start in parallel). PostgREST
    // then exits at once, so start again on fresh ports instead of failing.
    for (let start = 1; ; start++) {
      const port = await freePort()
      let adminPort = await freePort()

      // Two calls can hand back the same free port, which PostgREST refuses.
      while (adminPort === port) adminPort = await freePort()

      process.env.POSTGREST_URL = `http://127.0.0.1:${port}`
      process.env.POSTGREST_ADMIN_URL = `http://127.0.0.1:${adminPort}`
      let failure: Error | undefined
      postgrest = spawn('postgrest', [], {
        env: {
          ...process.env,
          PGRST_DB_URI: actorUrl.toString(),
          PGRST_DB_SCHEMAS: 'api',
          PGRST_DB_ANON_ROLE: 'anon',
          PGRST_SERVER_HOST: '127.0.0.1',
          PGRST_SERVER_PORT: String(port),
          PGRST_ADMIN_SERVER_PORT: String(adminPort),
        },
        stdio: ['ignore', 'ignore', 'pipe'],
      })
      let output = ''

      postgrest.stderr?.on('data', (chunk: Buffer) => {
        output += chunk.toString()
      })
      postgrest.on('error', (error) => {
        failure = error
      })

      let exited = false

      for (let attempt = 0; attempt < 100; attempt++) {
        if (failure) throw failure

        if (postgrest.exitCode !== null) {
          exited = true
          break
        }

        const ready = await fetch(`${process.env.POSTGREST_ADMIN_URL}/ready`)
          .then((response) => response.ok)
          .catch(() => false)

        if (ready) return stop

        await new Promise((resolve) => setTimeout(resolve, 100))
      }

      if (!exited) break

      // Only a taken port is worth another go; anything else fails at once
      // with PostgREST's own message.
      const portTaken =
        /address already in use|EADDRINUSE|Address in use/i.test(output)

      if (!portTaken || start >= 4)
        throw new Error(
          `PostgREST exited with ${postgrest.exitCode}: ${output.trim().slice(-500)}`,
        )
    }

    throw new Error('Isolated PostgREST did not become ready')
  } catch (error) {
    await stop()
    throw error
  }
}
