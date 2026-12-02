#!/usr/bin/env node
/**
 * Restore drill for the Railway deployment. See
 * docs/operations/railway-restore-drill.md.
 *
 * Creates two throwaway services next to the live ones: `restore-drill`
 * (docker/restore-drill: scratch PostgreSQL + PostgREST; dumps the live
 * database, restores it, compares every table) and `restore-drill-app` (the
 * app, booted against the restore). Reads the result from the drill's logs,
 * then deletes both services. The live database is only read: one
 * repeatable-read snapshot and pg_dump. Nothing is written to live services.
 *
 * Needs RAILWAY_API_TOKEN. Usage:
 *   node scripts/railway-restore-drill.mjs [--branch main] [--app-branch main]
 *     [--timeout-minutes 40] [--keep] [--cleanup-only] [--json report.json]
 *
 * Exits 0 only when DRILL_RESULT ok was read from the drill's logs.
 */
import { writeFileSync } from 'node:fs'

const API = 'https://backboard.railway.com/graphql/v2'
const PROJECT_NAME = 'sheetbase-eln'
const ENVIRONMENT = 'production'
const REPO = 'sheetbase-labs/sheetbase-eln'
const DRILL = 'restore-drill'
const DRILL_APP = 'restore-drill-app'
const RESTORE_DB = 'sheetbase_restore'

const args = process.argv.slice(2)

const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`)

  return i === -1 ? fallback : (args[i + 1] ?? true)
}

const branch = flag('branch', 'main')
const appBranch = flag('app-branch', 'main')
const timeoutMs = Number(flag('timeout-minutes', '40')) * 60_000
const keep = args.includes('--keep')
const cleanupOnly = args.includes('--cleanup-only')
const jsonPath = flag('json', null)

const token = process.env.RAILWAY_API_TOKEN

if (!token) {
  console.error('RAILWAY_API_TOKEN is required')
  process.exit(2)
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const log = (m) =>
  console.log(`[${new Date().toISOString().slice(11, 19)}] ${m}`)

async function gql(query, variables = {}) {
  const res = await fetch(API, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ query, variables }),
  })

  const body = await res.json()

  if (body.errors) {
    throw new Error(body.errors.map((e) => e.message).join('; '))
  }

  return body.data
}

async function locate() {
  const data = await gql(`{ projects { edges { node { id name
    environments { edges { node { id name } } }
    services { edges { node { id name } } } } } } }`)

  const project = data.projects.edges
    .map((e) => e.node)
    .find((p) => p.name === PROJECT_NAME)

  if (!project) throw new Error(`project ${PROJECT_NAME} not found`)

  const env = project.environments.edges
    .map((e) => e.node)
    .find((e) => e.name === ENVIRONMENT)

  if (!env) throw new Error(`environment ${ENVIRONMENT} not found`)

  const services = Object.fromEntries(
    project.services.edges.map((e) => [e.node.name, e.node.id]),
  )

  for (const name of ['postgres', 'app']) {
    if (!services[name]) throw new Error(`service ${name} not found`)
  }

  return { projectId: project.id, environmentId: env.id, services }
}

/** Reference syntax: the value is read by Railway, never by this script. */
const ref = (service, name) => `\${{${service}.${name}}}`

function drillVariables() {
  return {
    SRC_HOST: ref('postgres', 'RAILWAY_PRIVATE_DOMAIN'),
    SRC_PORT: '5432',
    SRC_USER: ref('postgres', 'POSTGRES_USER'),
    SRC_PASSWORD: ref('postgres', 'POSTGRES_PASSWORD'),
    SRC_DB: ref('postgres', 'POSTGRES_DB'),
    POSTGRES_USER: ref('postgres', 'POSTGRES_USER'),
    POSTGRES_PASSWORD: ref('postgres', 'POSTGRES_PASSWORD'),
    POSTGRES_DB: ref('postgres', 'POSTGRES_DB'),
    MIGRATOR_PASSWORD: ref('postgres', 'MIGRATOR_PASSWORD'),
    FORMULA_WRITER_PASSWORD: ref('postgres', 'FORMULA_WRITER_PASSWORD'),
    PIPELINE_SANDBOX_PASSWORD: ref('postgres', 'PIPELINE_SANDBOX_PASSWORD'),
    POSTGREST_AUTHENTICATOR_PASSWORD: ref(
      'postgres',
      'POSTGREST_AUTHENTICATOR_PASSWORD',
    ),
    PGRST_JWT_SECRET: ref('app', 'PGRST_JWT_SECRET'),
    RESTORE_DB,
    PROBE_APP_URL: `http://${DRILL_APP}.railway.internal:3000`,
    PROBE_TIMEOUT: String(Math.floor(timeoutMs / 1000) - 300),
  }
}

function appVariables() {
  const host = `${DRILL}.railway.internal`

  const url = (user, password) =>
    `postgresql://${user}:${password}@${host}:5432/${RESTORE_DB}`

  return {
    RAILWAY_DOCKERFILE_PATH: 'Dockerfile.railway',
    NODE_ENV: 'production',
    PORT: '3000',
    SHEETBASE_ENV: 'development',
    SHEETBASE_DEV_AUTH_FREE: 'true',
    SHEETBASE_DEV_USER_ID: ref('app', 'SHEETBASE_DEV_USER_ID'),
    SHEETBASE_DEV_USER_NAME: ref('app', 'SHEETBASE_DEV_USER_NAME'),
    SHEETBASE_SECRET_SOURCE: ref('app', 'SHEETBASE_SECRET_SOURCE'),
    SHEETBASE_ARTIFACT_VERSION: 'restore-drill',
    SHEETBASE_ARTIFACT_DIGEST: 'untracked',
    SHEETBASE_EXPECTED_MIGRATION: 'untracked',
    // Pause background sweeps (webhook deliveries and the like) whenever the
    // app is not being probed: the restored data holds live subscriptions.
    SHEETBASE_IDLE_AFTER_MS: '2000',
    FILE_STORAGE_BACKEND: 'database',
    BETTER_AUTH_SECRET: ref('app', 'BETTER_AUTH_SECRET'),
    BETTER_AUTH_URL: ref('app', 'BETTER_AUTH_URL'),
    PGRST_JWT_SECRET: ref('app', 'PGRST_JWT_SECRET'),
    DATABASE_URL: url(
      ref('postgres', 'POSTGRES_USER'),
      ref('postgres', 'POSTGRES_PASSWORD'),
    ),
    MIGRATION_DATABASE_URL: url(
      'migrator',
      ref('postgres', 'MIGRATOR_PASSWORD'),
    ),
    FORMULA_DATABASE_URL: url(
      'formula_runtime',
      ref('postgres', 'FORMULA_WRITER_PASSWORD'),
    ),
    PIPELINE_SANDBOX_DATABASE_URL: url(
      'pipeline_sandbox',
      ref('postgres', 'PIPELINE_SANDBOX_PASSWORD'),
    ),
    PGRST_DB_URI: url(
      'authenticator',
      ref('postgres', 'POSTGREST_AUTHENTICATOR_PASSWORD'),
    ),
    POSTGREST_URL: `http://${host}:3000`,
    POSTGREST_ADMIN_URL: `http://${host}:3001`,
  }
}

async function createService(
  { projectId, environmentId },
  name,
  br,
  variables,
  startCommand,
  rootDirectory,
) {
  // Created empty and connected afterwards, so the first build already has its
  // variables and start command.
  const data = await gql(
    `mutation($input: ServiceCreateInput!) { serviceCreate(input: $input) { id } }`,
    { input: { projectId, environmentId, name, variables } },
  )

  const id = data.serviceCreate.id

  await gql(
    `mutation($s: String!, $e: String!, $i: ServiceInstanceUpdateInput!) {
       serviceInstanceUpdate(serviceId: $s, environmentId: $e, input: $i) }`,
    {
      s: id,
      e: environmentId,
      i: {
        startCommand,
        rootDirectory,
        sleepApplication: false,
        restartPolicyType: 'NEVER',
      },
    },
  )
  await gql(
    `mutation($id: String!, $i: ServiceConnectInput!) { serviceConnect(id: $id, input: $i) { id } }`,
    { id, i: { repo: REPO, branch: br } },
  )
  await gql(
    `mutation($s: String!, $e: String!) { serviceInstanceDeploy(serviceId: $s, environmentId: $e, latestCommit: true) }`,
    { s: id, e: environmentId },
  )
  log(`created ${name} (${id}) from ${br}`)

  return id
}

async function latestDeployment(serviceId, environmentId) {
  const data = await gql(
    `query($s: String!, $e: String!) { serviceInstance(serviceId: $s, environmentId: $e) {
       latestDeployment { id status } } }`,
    { s: serviceId, e: environmentId },
  )

  return data.serviceInstance.latestDeployment
}

async function deploymentLogs(deploymentId) {
  const data = await gql(
    `query($d: String!) { deploymentLogs(deploymentId: $d, limit: 5000) { message } }`,
    { d: deploymentId },
  )

  return data.deploymentLogs.map((l) => l.message)
}

async function deleteServices(ctx, names) {
  for (const name of names) {
    const id = (await locate()).services[name]

    if (!id) continue
    await gql(
      `mutation($e: String!, $i: String!) { serviceDelete(environmentId: $e, id: $i) }`,
      { e: ctx.environmentId, i: id },
    )
    log(`deleted ${name}`)
  }

  const left = Object.keys((await locate()).services).filter((n) =>
    names.includes(n),
  )

  if (left.length > 0)
    throw new Error(`still present after delete: ${left.join(', ')}`)
}

async function main() {
  const ctx = await locate()
  const stale = [DRILL, DRILL_APP].filter((n) => ctx.services[n])

  if (cleanupOnly || stale.length > 0) {
    if (stale.length > 0) log(`removing leftover ${stale.join(', ')}`)
    await deleteServices(ctx, stale)

    if (cleanupOnly) return 0
  }

  let result = 1

  try {
    const deadline = Date.now() + timeoutMs

    const drillId = await createService(
      ctx,
      DRILL,
      branch,
      drillVariables(),
      null,
      'docker/restore-drill',
    )

    let appId = null
    let seen = 0
    let appFailures = 0

    while (Date.now() < deadline) {
      await sleep(30_000)
      const d = await latestDeployment(drillId, ctx.environmentId)
      const a = appId ? await latestDeployment(appId, ctx.environmentId) : null

      log(`drill ${d?.status ?? '-'}, app ${a?.status ?? 'not started'}`)

      if (d && ['FAILED', 'CRASHED'].includes(d.status)) {
        console.log((await deploymentLogs(d.id)).slice(-40).join('\n'))
        throw new Error('the drill container failed')
      }

      if (a && ['FAILED', 'CRASHED'].includes(a.status)) {
        appFailures += 1

        if (appFailures === 1) {
          console.log((await deploymentLogs(a.id)).slice(-40).join('\n'))
        }

        if (appFailures >= 3) {
          console.error('the app did not boot on the restore')
          break
        }
      }

      if (!d || !['SUCCESS', 'DEPLOYING'].includes(d.status)) continue
      const lines = await deploymentLogs(d.id)
      const mine = lines.filter((m) => /^DRILL_(STEP|APP|CHECK)/.test(m))

      for (const l of mine.slice(seen)) log(l)
      seen = mine.length

      // The app needs the restored database to exist before it starts.
      if (
        !appId &&
        lines.some((m) => m.startsWith('DRILL_STEP postgrest started'))
      ) {
        appId = await createService(
          ctx,
          DRILL_APP,
          appBranch,
          appVariables(),
          "sh -c 'node scripts/migrate-once.mjs && node scripts/serve-production.mjs'",
          null,
        )
      }

      if (lines.some((m) => m.startsWith('DRILL_RESULT')) && !appId) {
        // The restore itself failed: there is nothing for an app to boot on.
        appId = 'none'
      }

      if (lines.some((m) => m.startsWith('DRILL_DONE'))) {
        const begin = lines.indexOf('DRILL_REPORT_BEGIN')
        const end = lines.indexOf('DRILL_REPORT_END')

        console.log(lines.slice(begin, end + 1).join('\n'))
        const verdict = lines.find((m) => m.startsWith('DRILL_RESULT'))

        console.log(verdict)

        for (const l of lines.filter((m) => m.startsWith('DRILL_APP'))) {
          console.log(l)
        }

        if (jsonPath) {
          writeFileSync(
            jsonPath,
            JSON.stringify(
              {
                finishedAt: new Date().toISOString(),
                ok: verdict === 'DRILL_RESULT ok',
                lines: lines.filter((m) =>
                  /^(DRILL_|[a-z_]+=|api\.|internal\.|drizzle\.|[a-z_]+\|)/.test(
                    m,
                  ),
                ),
              },
              null,
              2,
            ),
          )
        }

        result = verdict === 'DRILL_RESULT ok' ? 0 : 1
        break
      }
    }

    if (result !== 0 && Date.now() >= deadline) {
      console.error('timed out waiting for the drill')
    }
  } finally {
    if (keep) {
      log(
        '--keep: leaving the drill services in place; delete them with --cleanup-only',
      )
    } else {
      await deleteServices(ctx, [DRILL, DRILL_APP])
    }
  }

  return result
}

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error(error.message)
    process.exit(1)
  },
)
