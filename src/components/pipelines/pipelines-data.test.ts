import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import {
  buildPipelineRows,
  currentVersion,
  declaredRunInputs,
  draftVersion,
  fetchPipelineOutputTargets,
  fetchSchemaVersionFields,
  resolveRunForWorkItem,
  runStatus,
  runNeedsDetails,
  startAndExecuteRun,
} from './pipelines-data'
import { createDataClient } from '#/lib/data-client'
import type {
  PipelineDefinitionVersionWire,
  PipelineDefinitionWire,
  PipelineRunWire,
} from '#/lib/pipelines/types'

function listing(rows: Record<string, z.core.util.JSONType[]>) {
  const fetchRows = vi.fn<typeof fetch>(async (input) => {
    const resource =
      z.string().parse(input).split('?')[0].split('/').at(-1) ?? ''

    return Response.json(rows[resource] ?? [])
  })

  return { ...createDataClient(fetchRows), fetchRows }
}

function definition(
  overrides: Partial<PipelineDefinitionWire> = {},
): PipelineDefinitionWire {
  return {
    id: 'def-1',
    workspace_id: 'ws-1',
    key: 'glucose_trend',
    name: 'Glucose trend',
    description: null,
    lifecycle: 'active',
    revision: 1,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    created_by_user_id: null,
    updated_by_user_id: null,
    ...overrides,
  }
}

function version(
  overrides: Partial<PipelineDefinitionVersionWire> = {},
): PipelineDefinitionVersionWire {
  return {
    id: 'v-1',
    definition_id: 'def-1',
    workspace_id: 'ws-1',
    version: 1,
    lifecycle: 'published',
    configuration_format_version: 1,
    configuration: {},
    revision: 1,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    created_by_user_id: null,
    published_at: '2026-01-02T00:00:00Z',
    published_by_user_id: null,
    retired_at: null,
    retired_by_user_id: null,
    ...overrides,
  }
}

function run(overrides: Partial<PipelineRunWire> = {}): PipelineRunWire {
  return {
    id: 'run-1',
    workspace_id: 'ws-1',
    definition_version_id: 'v-1',
    trigger_kind: 'manual',
    status: 'succeeded',
    attempt: 1,
    retry_of_run_id: null,
    trigger_occurrence_id: null,
    schedule_id: null,
    input_digest: null,
    parameters: {},
    input_versions: {},
    result: {},
    error_code: null,
    error_message: null,
    started_at: '2026-02-01T10:00:00Z',
    finished_at: '2026-02-01T10:00:02Z',
    actor_user_id: null,
    actor_credential_id: null,
    created_at: '2026-02-01T10:00:00Z',
    ...overrides,
  }
}

describe('startAndExecuteRun', () => {
  it('retries the failed run when the same inputs are run again', async () => {
    const starts: unknown[] = []

    const fetchRows = vi.fn<typeof fetch>(async (input, init) => {
      const url = z.string().parse(input)

      if (url.includes('start_pipeline_run')) {
        const args = z
          .object({ p_retry_of_run_id: z.string().nullable() })
          .parse(JSON.parse(z.string().parse(init?.body)))

        starts.push(args.p_retry_of_run_id)

        return args.p_retry_of_run_id
          ? Response.json(run({ id: 'run-9', status: 'running' }))
          : Response.json(
              {
                code: 'SB045',
                message: 'inputs previously failed; retry with retry_of_run_id',
              },
              { status: 400 },
            )
      }

      return Response.json([
        run({
          id: 'other-inputs',
          status: 'failed',
          input_versions: { b: '2', a: '9' },
        }),
        run({
          id: 'scheduled',
          status: 'failed',
          trigger_occurrence_id: 'schedule:1',
          input_versions: { b: '2', a: '1' },
        }),
        run({
          id: 'failed-before',
          status: 'failed',
          input_versions: { b: '2', a: '1' },
        }),
      ])
    })

    const started = await startAndExecuteRun(
      {
        workspaceId: 'ws-1',
        definitionVersionId: 'v-1',
        inputVersions: { a: '1', b: '2' },
      },
      () => {},
      createDataClient(fetchRows),
    )

    expect(started.id).toBe('run-9')
    expect(starts).toEqual([null, 'failed-before'])
  })
})

describe('buildPipelineRows', () => {
  it('chooses the newest published version and counts runs across versions', () => {
    const rows = buildPipelineRows(
      [definition()],
      [
        version({ id: 'v-1', version: 1, lifecycle: 'retired' }),
        version({ id: 'v-2', version: 2, lifecycle: 'published' }),
        version({ id: 'v-3', version: 3, lifecycle: 'draft' }),
      ],
      [
        run({ id: 'run-a', definition_version_id: 'v-1' }),
        run({
          id: 'run-b',
          definition_version_id: 'v-2',
          started_at: '2026-03-01T10:00:00Z',
        }),
      ],
    )

    expect(rows[0].current?.id).toBe('v-2')
    expect(rows[0].draft?.id).toBe('v-3')
    expect(rows[0].runCount).toBe(2)

    expect(rows[0].lastRun?.id).toBe('run-b')
  })

  it('reports no current version when only a draft exists', () => {
    const rows = buildPipelineRows(
      [definition()],
      [version({ id: 'v-1', lifecycle: 'draft' })],
      [],
    )

    expect(rows[0].draft?.id).toBe('v-1')
    expect(rows[0].runCount).toBe(0)
    expect(rows[0].lastRun).toBeUndefined()
  })
})

describe('currentVersion and draftVersion', () => {
  it('prefers published over draft and retired', () => {
    const versions = [
      version({ id: 'draft', version: 3, lifecycle: 'draft' }),
      version({ id: 'published', version: 2, lifecycle: 'published' }),
      version({ id: 'retired', version: 1, lifecycle: 'retired' }),
    ]

    expect(currentVersion(versions)?.id).toBe('published')
    expect(draftVersion(versions)?.id).toBe('draft')
  })
})

it('keeps run inputs and parameters whose optional flags are omitted or null', () => {
  const configured = version({
    configuration: {
      inputs: [{ name: 'readings' }, { name: 'controls', required: null }],
      parameters: [
        {
          name: 'threshold',
          type: 'decimal',
          required: null,
          default: 0,
          description: null,
        },
      ],
    },
  })

  const declarations = declaredRunInputs(configured)

  expect(declarations.inputs.map((input) => input.name)).toEqual([
    'readings',
    'controls',
  ])
  expect(declarations.parameters.map((parameter) => parameter.name)).toEqual([
    'threshold',
  ])
  expect(runNeedsDetails(configured)).toBe(true)
})

it('retains finite defaults and refuses nonfinite persisted parameter values', () => {
  const configured = version({
    configuration: {
      inputs: [{ name: 'readings' }],
      parameters: [{ name: 'threshold', type: 'decimal', default: 1.25 }],
    },
  })

  expect(declaredRunInputs(configured).parameters[0]?.default).toBe(1.25)

  for (const invalid of [NaN, Infinity, -Infinity]) {
    const decoded = declaredRunInputs({
      ...configured,
      configuration: {
        ...configured.configuration,
        parameters: [{ name: 'threshold', type: 'decimal', default: invalid }],
      },
    })

    expect(decoded.inputs.map((input) => input.name)).toEqual(['readings'])
    expect(decoded.parameters).toEqual([])
  }
})

describe('runStatus', () => {
  it('maps run statuses to tone and label', () => {
    expect(runStatus('running')).toEqual({ tone: 'progress', label: 'Running' })
    expect(runStatus('waiting')).toEqual({
      tone: 'review',
      label: 'Waiting for a person',
    })
    expect(runStatus('succeeded')).toEqual({ tone: 'ok', label: 'Succeeded' })
    expect(runStatus('failed')).toEqual({ tone: 'bad', label: 'Failed' })
    expect(runStatus('cancelled')).toEqual({
      tone: 'stored',
      label: 'Cancelled',
    })
  })
})

describe('resolveRunForWorkItem', () => {
  const client = listing

  it('finds the run a waiting item’s prompt belongs to', async () => {
    const runId = await resolveRunForWorkItem(
      { kind: 'run_waiting', sourceId: 'prompt-1', identifier: 'glucose' },
      client({ pipeline_run_prompts: [{ run_id: 'run-7' }] }),
    )

    expect(runId).toBe('run-7')
  })

  it('finds the newest failed run of the pipeline a failed item names', async () => {
    const c = client({
      pipeline_definitions: [{ id: 'def-1' }],
      pipeline_definition_versions: [{ id: 'v-1' }, { id: 'v-2' }],
      pipeline_runs: [{ id: 'run-9' }],
    })

    const runId = await resolveRunForWorkItem(
      { kind: 'run_failed', sourceId: null, identifier: 'glucose' },
      c,
    )

    expect(runId).toBe('run-9')
    expect(c.fetchRows.mock.calls.at(-1)?.[0]).toContain(
      'definition_version_id=in.(v-1,v-2)&status=eq.failed',
    )
  })

  it('has no run for a pipeline that no longer exists, or another kind', async () => {
    expect(
      await resolveRunForWorkItem(
        { kind: 'run_failed', sourceId: null, identifier: 'gone' },
        client({}),
      ),
    ).toBeNull()
    expect(
      await resolveRunForWorkItem(
        { kind: 'data_issue', sourceId: null, identifier: 'DS-1' },
        client({}),
      ),
    ).toBeNull()
  })
})

describe('pipeline output targets', () => {
  it('offers active schema versions (a schema version is never "published")', async () => {
    const c = listing({
      dataset_schema_versions: [{ id: 'sv-1', schema_id: 's-1', version: 2 }],
      dataset_schema_definitions: [{ id: 's-1', name: 'Viability' }],
      datasets: [
        {
          id: 'd-1',
          name: 'Runs',
          display_id: 'DS-0001',
          schema_version_id: 'sv-1',
        },
      ],
    })

    const targets = await fetchPipelineOutputTargets(c)
    expect(targets.schemaVersions).toEqual([
      { id: 'sv-1', label: 'Viability v2' },
    ])
    expect(targets.datasets).toEqual([
      {
        id: 'd-1',
        name: 'Runs',
        displayId: 'DS-0001',
        schemaVersionId: 'sv-1',
      },
    ])

    const queries = c.fetchRows.mock.calls.map((call) =>
      z.string().parse(call[0]),
    )

    expect(queries.join(' ')).toContain('lifecycle=eq.active')
    expect(queries.join(' ')).not.toContain('lifecycle=eq.published')
  })

  it('reads a schema version’s fields as the keys a SQL step uses', async () => {
    const c = listing({
      dataset_schema_version_fields: [
        {
          key: 'sample',
          label: 'Sample',
          logical_type: 'text',
          nullable: false,
        },
        { key: 'od', label: 'OD', logical_type: 'decimal', nullable: true },
      ],
    })

    expect(await fetchSchemaVersionFields(c, 'sv-1')).toEqual([
      { key: 'sample', label: 'Sample', type: 'text', required: true },
      { key: 'od', label: 'OD', type: 'decimal', required: false },
    ])
  })
})
