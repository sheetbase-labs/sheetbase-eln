// Puts a merged commit live on sheetbase.dev (Railway project "sheetbase-eln").
//
// Railway builds each push to main itself, but holds the build as "needs
// approval" because the merge queue, not a person on the Railway project,
// pushes the merge. This releases that build for the app and the Python
// runner, or starts one for the commit if none is waiting, then waits until
// the app is up. PostgREST needs no restart: the app's migration step sends
// NOTIFY pgrst, 'reload schema' and PostgREST reloads its schema on it.
//
// Env: RAILWAY_TOKEN (a Railway project token for the production
// environment), COMMIT_SHA (the commit to deploy).

const API = 'https://backboard.railway.com/graphql/v2'
const ENVIRONMENT_ID = '40430531-3b47-40b8-9f26-3ea0968cbd85'

const SERVICES = {
  app: 'f4ad24c9-d942-4ef2-bc9e-86a2cfa81487',
  'python-runner': 'f77f0919-5433-406d-848e-cb23f248c8e3',
}

const SITE = 'https://sheetbase.dev/api/health/ready'

const token = process.env.RAILWAY_TOKEN
const sha = process.env.COMMIT_SHA

if (!token || !sha) {
  console.error('RAILWAY_TOKEN and COMMIT_SHA are required')
  process.exit(1)
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function gql(query, variables = {}) {
  const response = await fetch(API, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Project-Access-Token': token,
    },
    body: JSON.stringify({ query, variables }),
  })

  const body = await response.json().catch(() => ({}))

  if (!response.ok || body.errors) {
    throw new Error(
      `Railway answered ${response.status}: ${JSON.stringify(body.errors ?? body)}`,
    )
  }

  return body.data
}

async function deploymentFor(serviceId) {
  const data = await gql(
    `query ($serviceId: String!, $environmentId: String!) {
      deployments(first: 10, input: { serviceId: $serviceId, environmentId: $environmentId }) {
        edges { node { id status meta } }
      }
    }`,
    { serviceId, environmentId: ENVIRONMENT_ID },
  )

  return data.deployments.edges
    .map((edge) => edge.node)
    .find((node) => node.meta?.commitHash === sha)
}

async function release(name, serviceId) {
  // Railway sees the push within seconds; give it two minutes.
  let deployment

  for (let i = 0; i < 24 && !deployment; i++) {
    deployment = await deploymentFor(serviceId)

    if (!deployment) await sleep(5000)
  }

  if (deployment && deployment.status !== 'NEEDS_APPROVAL') {
    console.log(`${name}: ${sha.slice(0, 8)} is already ${deployment.status}`)

    return deployment.id
  }

  if (deployment) {
    try {
      await gql('mutation ($id: String!) { deploymentApprove(id: $id) }', {
        id: deployment.id,
      })
      console.log(`${name}: released the waiting build of ${sha.slice(0, 8)}`)

      return deployment.id
    } catch (error) {
      console.log(
        `${name}: could not release the waiting build (${error.message}); starting one instead`,
      )
    }
  }

  const data = await gql(
    `mutation ($serviceId: String!, $environmentId: String!, $commitSha: String!) {
      serviceInstanceDeployV2(serviceId: $serviceId, environmentId: $environmentId, commitSha: $commitSha)
    }`,
    { serviceId, environmentId: ENVIRONMENT_ID, commitSha: sha },
  )

  console.log(`${name}: started a build of ${sha.slice(0, 8)}`)

  return data.serviceInstanceDeployV2
}

async function waitFor(name, id) {
  // A full app build takes about three minutes; allow twenty.
  for (let i = 0; i < 120; i++) {
    const { deployment } = await gql(
      'query ($id: String!) { deployment(id: $id) { status } }',
      { id },
    )

    if (deployment.status === 'SUCCESS' || deployment.status === 'SLEEPING')
      return

    if (
      ['FAILED', 'CRASHED', 'REMOVED', 'SKIPPED'].includes(deployment.status)
    ) {
      throw new Error(
        `${name}: the build of ${sha.slice(0, 8)} ended ${deployment.status}; the running version stays up`,
      )
    }

    await sleep(10000)
  }

  throw new Error(
    `${name}: the build of ${sha.slice(0, 8)} did not finish in twenty minutes`,
  )
}

const ids = {}

for (const [name, serviceId] of Object.entries(SERVICES))
  ids[name] = await release(name, serviceId)

for (const [name, id] of Object.entries(ids)) await waitFor(name, id)

for (let i = 0; i < 12; i++) {
  const response = await fetch(SITE).catch(() => undefined)

  if (response?.ok) {
    console.log(`sheetbase.dev is on ${sha.slice(0, 8)} and answering`)
    process.exit(0)
  }

  await sleep(10000)
}

console.error('sheetbase.dev did not answer its health check after the deploy')

process.exit(1)
