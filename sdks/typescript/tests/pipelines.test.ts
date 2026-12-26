import { describe, expect, it } from 'vitest'
import { SheetbaseClient } from '../src/client.js'
import {
  applyStepSource,
  notebookToPython,
  PermissionDeniedError,
  VersionFileError,
} from '../src/index.js'
import {
  BASE_URL,
  CREDENTIAL,
  createMockFetch,
  type MockRoute,
} from './helpers.js'

const WS = '11111111-1111-4111-8111-111111111111'
const DEF = '22222222-2222-4222-8222-222222222222'
const CODE = "def transform(inputs, parameters):\n    return inputs['a']\n"

function makeClient(routes: MockRoute[] = []) {
  const fetch = createMockFetch(routes)
  const client = new SheetbaseClient({
    baseUrl: BASE_URL,
    credential: CREDENTIAL,
    scopes: ['pipelines:read', 'pipelines:write'],
    fetch,
  })
  return { client, fetch }
}

const config = {
  configVersion: 2,
  mode: 'standard',
  pythonRuntime: 'sha256:abc',
  steps: [
    { name: 'clean', kind: 'sql', statement: 'select 1' },
    { name: 'tell', kind: 'notify', notify: { subscriptionId: 's' } },
  ],
}

describe('PipelinesResource reads', () => {
  it('queries runs, logs and outputs through the table path', async () => {
    const { client, fetch } = makeClient([
      {
        method: 'GET',
        path: '/api/db/pipeline_runs',
        handler: () => ({
          status: 200,
          json: [{ id: 'r1', status: 'failed' }],
        }),
      },
      {
        method: 'GET',
        path: '/api/db/pipeline_run_logs',
        handler: () => ({ status: 200, json: [] }),
      },
      {
        method: 'GET',
        path: '/api/db/pipeline_run_outputs',
        handler: () => ({ status: 200, json: [] }),
      },
    ])
    expect(await client.pipelines.getRun('r1')).toEqual({
      id: 'r1',
      status: 'failed',
    })
    await client.pipelines.runLogs('r1')
    await client.pipelines.runOutputs('r1')
    await client.pipelines.runs({ status: 'failed', limit: 5 })
    const urls = fetch.calls
      .map((call) => call.url)
      .filter((url) => url.startsWith('/api/db'))
    expect(urls[0]).toContain('id=eq.r1')
    expect(urls[1]).toContain('run_id=eq.r1')
    expect(urls[1]).toContain('order=sequence.asc')
    expect(urls[3]).toContain('status=eq.failed')
    expect(urls[3]).toContain('limit=5')
  })

  it('finds a pipeline by key or id', async () => {
    const { client, fetch } = makeClient([
      {
        method: 'GET',
        path: '/api/db/pipeline_definitions',
        handler: () => ({ status: 200, json: [{ id: DEF }] }),
      },
    ])
    await client.pipelines.get('nightly')
    await client.pipelines.get(DEF)
    expect(fetch.calls[1].url).toContain('key=eq.nightly')
    expect(fetch.calls[2].url).toContain(`id=eq.${DEF}`)
  })

  it('waits for a run to settle', async () => {
    let calls = 0
    const { client } = makeClient([
      {
        method: 'GET',
        path: '/api/db/pipeline_runs',
        handler: () => ({
          status: 200,
          json: [{ id: 'r1', status: ++calls < 3 ? 'running' : 'succeeded' }],
        }),
      },
    ])
    const run = await client.pipelines.waitForRun('r1', { intervalMs: 1 })
    expect(run.status).toBe('succeeded')
    expect(calls).toBe(3)
  })

  it('gives up when the run does not settle in time', async () => {
    const { client } = makeClient([
      {
        method: 'GET',
        path: '/api/db/pipeline_runs',
        handler: () => ({
          status: 200,
          json: [{ id: 'r1', status: 'running' }],
        }),
      },
    ])
    await expect(
      client.pipelines.waitForRun('r1', { timeoutMs: 5, intervalMs: 10 }),
    ).rejects.toThrow(/still running/)
  })
})

describe('PipelinesResource.trigger', () => {
  it('uses the pipeline secret, not the access token, and sends the idempotency key', async () => {
    const { client, fetch } = makeClient([
      {
        method: 'POST',
        path: `/api/pipelines/webhook/${DEF}`,
        handler: () => ({
          status: 200,
          json: { runId: 'r1', status: 'succeeded' },
        }),
      },
    ])
    const result = await client.pipelines.trigger({
      definitionId: DEF,
      webhookToken: 'secret-token',
      idempotencyKey: 'batch-7',
      parameters: { n: 1 },
    })
    expect(result).toEqual({ runId: 'r1', status: 'succeeded' })
    const call = fetch.calls.find((entry) => entry.url.includes('/webhook/'))!
    expect(call.headers?.Authorization).toBe('Bearer secret-token')
    expect(call.headers?.['Idempotency-Key']).toBe('batch-7')
    expect(JSON.parse(call.body!)).toEqual({ parameters: { n: 1 } })
    expect(fetch.calls.some((entry) => entry.url === '/api/token')).toBe(false)
  })

  it('returns a failed run instead of throwing, and throws on a refusal', async () => {
    const failing = makeClient([
      {
        method: 'POST',
        path: `/api/pipelines/webhook/${DEF}`,
        handler: () => ({
          status: 422,
          json: { runId: 'r2', status: 'failed' },
        }),
      },
    ])
    expect(
      await failing.client.pipelines.trigger({
        definitionId: DEF,
        webhookToken: 't',
        idempotencyKey: 'k',
      }),
    ).toEqual({ runId: 'r2', status: 'failed' })

    const refused = makeClient([
      {
        method: 'POST',
        path: `/api/pipelines/webhook/${DEF}`,
        handler: () => ({
          status: 403,
          json: { error: 'The webhook could not start a run.' },
        }),
      },
    ])
    await expect(
      refused.client.pipelines.trigger({
        definitionId: DEF,
        webhookToken: 't',
        idempotencyKey: 'k',
      }),
    ).rejects.toBeInstanceOf(PermissionDeniedError)
  })
})

describe('step source', () => {
  it('replaces the first or a named step, keeping the rest', () => {
    const main = applyStepSource(config, {
      code: CODE,
      requirements: ['pandas==2.2.2'],
    })
    expect(main.steps[0]).toEqual({
      name: 'clean',
      kind: 'python',
      statement: CODE,
    })
    expect(main.pythonRequirements).toEqual(['pandas==2.2.2'])
    expect(config.steps[0].kind).toBe('sql')

    const step = applyStepSource(config, { code: CODE, step: 'clean' })
    expect(step.steps[0]).toEqual({
      name: 'clean',
      kind: 'python',
      statement: CODE,
    })

    const bare = applyStepSource({ ...config, steps: [] }, { code: CODE })
    expect(bare.steps).toEqual([
      { name: 'analysis', kind: 'python', statement: CODE },
    ])
  })

  it('refuses sources that cannot run and unknown steps', () => {
    expect(() => applyStepSource(config, { code: '  ' })).toThrow(/empty/)
    expect(() => applyStepSource(config, { code: 'x = 1' })).toThrow(
      /transform/,
    )
    expect(() => applyStepSource(config, { code: CODE, step: 'nope' })).toThrow(
      /no step named/,
    )
    expect(() => applyStepSource(config, { code: CODE, step: 'tell' })).toThrow(
      /holds no code/,
    )
  })

  it('needs a runtime pin when the pipeline has none', () => {
    const bare = { ...config, pythonRuntime: undefined }
    expect(() => applyStepSource(bare, { code: CODE })).toThrow(/pythonRuntime/)
    expect(
      applyStepSource(bare, { code: CODE, pythonRuntime: 'sha256:def' })
        .pythonRuntime,
    ).toBe('sha256:def')
  })

  it('turns a notebook into a script of its code cells', () => {
    const text = notebookToPython({
      cells: [
        { cell_type: 'markdown', source: ['# title'] },
        {
          cell_type: 'code',
          source: ['%matplotlib inline\n', 'import pandas as pd'],
        },
        {
          cell_type: 'code',
          source: 'def transform(inputs, parameters):\n    return []',
        },
      ],
    })
    expect(text).toBe(
      '# %matplotlib inline\nimport pandas as pd\n\ndef transform(inputs, parameters):\n    return []\n',
    )
    expect(() => notebookToPython({})).toThrow(/no cells/)
  })
})

describe('PipelinesResource.syncStep', () => {
  const version = (lifecycle: string, revision = 3) => ({
    id: 'v-' + lifecycle,
    lifecycle,
    version: lifecycle === 'draft' ? 2 : 1,
    revision,
    configuration: config,
  })

  it('updates the open draft with its revision', async () => {
    const { client, fetch } = makeClient([
      {
        method: 'GET',
        path: '/api/db/pipeline_definition_versions',
        handler: () => ({
          status: 200,
          json: [version('draft'), version('published')],
        }),
      },
      {
        method: 'POST',
        path: '/api/db/rpc/update_pipeline_definition_version_draft',
        handler: () => ({ status: 200, json: { id: 'v-draft' } }),
      },
    ])
    const result = await client.pipelines.syncStep({
      workspaceId: WS,
      definitionId: DEF,
      source: { code: CODE },
    })
    expect(result.created).toBe(false)
    const sent = JSON.parse(
      fetch.calls.find((call) => call.url.includes('update_pipeline'))!.body!,
    )
    expect(sent.p_version_id).toBe('v-draft')
    expect(sent.p_expected_revision).toBe(3)
    expect(sent.p_configuration.steps[0].statement).toBe(CODE)
  })

  it('starts a draft from the latest version when none is open', async () => {
    const { client, fetch } = makeClient([
      {
        method: 'GET',
        path: '/api/db/pipeline_definition_versions',
        handler: () => ({ status: 200, json: [version('published')] }),
      },
      {
        method: 'POST',
        path: '/api/db/rpc/create_pipeline_definition_version',
        handler: () => ({ status: 200, json: { id: 'new' } }),
      },
    ])
    const result = await client.pipelines.syncStep({
      workspaceId: WS,
      definitionId: DEF,
      source: { code: CODE },
    })
    expect(result.created).toBe(true)
    expect(
      fetch.calls.some((call) => call.url.includes('update_pipeline')),
    ).toBe(false)
  })
})

describe('version files', () => {
  const definition = {
    id: DEF,
    workspace_id: WS,
    key: 'assay',
    display_id: 'PL-0021',
    name: 'Assay',
  }
  const advanced = { ...config, mode: 'advanced' }
  const draft = {
    id: 'v-draft',
    lifecycle: 'draft',
    version: 2,
    revision: 3,
    configuration: advanced,
  }
  const reads: MockRoute[] = [
    {
      method: 'POST',
      path: '/api/db/rpc/record_pipeline_version_push',
      handler: () => ({ status: 200, json: { id: 'v-draft' } }),
    },
    {
      method: 'GET',
      path: '/api/db/pipeline_parameter_sets',
      handler: () => ({ status: 200, json: [] }),
    },
    {
      method: 'GET',
      path: '/api/db/pipeline_definitions',
      handler: () => ({ status: 200, json: [definition] }),
    },
    {
      method: 'GET',
      path: '/api/db/pipeline_definition_versions',
      handler: () => ({ status: 200, json: [draft] }),
    },
  ]

  it('looks a pipeline up by display id and pulls its draft as YAML', async () => {
    const { client, fetch } = makeClient([
      ...reads,
      {
        method: 'POST',
        path: '/api/pipelines/version-file',
        handler: () => ({ status: 200, json: { text: 'pipeline: PL-0021\n' } }),
      },
    ])
    expect(await client.pipelines.pullVersionFile('pl-0021')).toBe(
      'pipeline: PL-0021\n',
    )
    expect(
      fetch.calls.some((c) => c.url.includes('display_id=eq.PL-0021')),
    ).toBe(true)
  })

  it('pushes a file as the open draft', async () => {
    const { client, fetch } = makeClient([
      ...reads,
      {
        method: 'POST',
        path: '/api/pipelines/version-file',
        handler: () => ({
          status: 200,
          json: {
            ok: true,
            configuration: advanced,
            problems: [],
            lineCount: 3,
          },
        }),
      },
      {
        method: 'POST',
        path: '/api/db/rpc/update_pipeline_definition_version_draft',
        handler: () => ({ status: 200, json: { id: 'v-draft' } }),
      },
    ])
    const result = await client.pipelines.pushVersionFile('PL-0021', 'text', {
      commit: '3f2a1c9',
    })
    expect(result.created).toBe(false)
    const sent = fetch.calls.find((c) => c.url.includes('update_pipeline'))
    expect(JSON.parse(sent!.body!).p_expected_revision).toBe(3)
    const pushed = fetch.calls.find((c) => c.url.includes('record_pipeline'))
    expect(JSON.parse(pushed!.body!)).toEqual({
      p_workspace_id: expect.any(String),
      p_version_id: 'v-draft',
      p_commit: '3f2a1c9',
    })
  })

  it('makes a pipeline and fills it from a file that numbers a dataset', async () => {
    const { client, fetch } = makeClient([
      {
        method: 'POST',
        path: '/api/db/rpc/create_pipeline_definition',
        handler: () => ({ status: 200, json: { id: 'p-1' } }),
      },
      {
        method: 'GET',
        path: '/api/db/pipeline_definition_versions',
        handler: () => ({ status: 200, json: [] }),
      },
      {
        method: 'GET',
        path: '/api/db/datasets',
        handler: () => ({
          status: 200,
          json: [{ id: 'd-1', display_id: 'DS-0298' }],
        }),
      },
      ...reads,
      {
        method: 'POST',
        path: '/api/pipelines/version-file',
        handler: () => ({
          status: 200,
          json: {
            ok: true,
            configuration: advanced,
            problems: [],
            lineCount: 3,
          },
        }),
      },
      {
        method: 'POST',
        path: '/api/db/rpc/create_pipeline_definition_version',
        handler: () => ({ status: 200, json: { id: 'v-1' } }),
      },
    ])
    await client.pipelines.create({
      workspaceId: 'w-1',
      key: 'low_glucose',
      name: 'Low glucose',
    })
    const result = await client.pipelines.pushVersionFile(
      'PL-0021',
      'inputs:\n  readings: { dataset: DS-0298 }\n',
    )
    expect(result.created).toBe(true)
    const read = fetch.calls.find((c) => c.url.includes('version-file'))
    expect(JSON.parse(read!.body!).datasets).toEqual({ 'DS-0298': 'd-1' })
  })

  it('sets the start rules the file names', async () => {
    const rules = { conditionsMatch: 'all', minNewRows: 50, waitMinutes: 10 }
    const { client, fetch } = makeClient([
      ...reads,
      {
        method: 'POST',
        path: '/api/pipelines/version-file',
        handler: () => ({
          status: 200,
          json: {
            ok: true,
            configuration: advanced,
            startRules: rules,
            problems: [],
            lineCount: 3,
          },
        }),
      },
      {
        method: 'POST',
        path: '/api/db/rpc/update_pipeline_definition_version_draft',
        handler: () => ({ status: 200, json: { id: 'v-draft' } }),
      },
      {
        method: 'POST',
        path: '/api/db/rpc/set_pipeline_start_rules',
        handler: () => ({ status: 200, json: {} }),
      },
    ])
    await client.pipelines.pushVersionFile('PL-0021', 'text')
    const sent = fetch.calls.find((c) => c.url.includes('set_pipeline_start'))
    expect(JSON.parse(sent!.body!).p_rules).toEqual(rules)
  })

  it('throws the problems and saves nothing', async () => {
    const { client, fetch } = makeClient([
      ...reads,
      {
        method: 'POST',
        path: '/api/pipelines/version-file',
        handler: () => ({
          status: 200,
          json: {
            ok: false,
            configuration: null,
            lineCount: 3,
            problems: [
              { line: 4, column: 3, length: 1, message: 'Unknown key.' },
            ],
          },
        }),
      },
    ])
    const error = await client.pipelines
      .pushVersionFile('assay', 'text')
      .catch((e) => e)
    expect(error).toBeInstanceOf(VersionFileError)
    expect(error.problems[0].line).toBe(4)
    expect(fetch.calls.some((c) => c.url.includes('/rpc/'))).toBe(false)
  })
})
