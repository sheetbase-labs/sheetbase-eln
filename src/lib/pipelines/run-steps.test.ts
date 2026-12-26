import { describe, expect, it } from 'vitest'

import { runNumbers, runSteps } from './run-steps'
import type { PipelineRunLogWire } from './types'

const config = {
  steps: [
    { name: 'analysis', kind: 'sql' as const, statement: 'select 1' },
    { name: 'check_units', kind: 'sql' as const, statement: 's' },
    { name: 'deconvolve', kind: 'python' as const, statement: 'p' },
    { name: 'save', kind: 'sql' as const, statement: 's' },
  ],
}

function log(partial: Partial<PipelineRunLogWire>): PipelineRunLogWire {
  return {
    id: '1',
    workspace_id: 'w',
    run_id: 'r',
    sequence: 1,
    level: 'info',
    stage: 'run',
    message: '',
    detail: {},
    at: '2026-09-25T09:00:00Z',
    ...partial,
  }
}

describe('runSteps', () => {
  it('marks every step done on a succeeded run', () => {
    const steps = runSteps(config, { status: 'succeeded' }, [])
    expect(steps.map((s) => s.state)).toEqual(['done', 'done', 'done', 'done'])
  })

  it('stops a failed run at the step its error log names', () => {
    const steps = runSteps(config, { status: 'failed' }, [
      log({ level: 'error', detail: { step: 'deconvolve' } }),
    ])

    expect(steps.map((s) => s.state)).toEqual([
      'done',
      'done',
      'failed',
      'not_started',
    ])
    expect(steps[2].note).toBe('Python · stopped here')
    expect(steps[1].label).toBe('Check units')
  })

  it('shows how far a run got that a person stopped at a question', () => {
    const steps = runSteps(config, { status: 'cancelled' }, [], {
      step_id: 'deconvolve',
    })

    expect(steps.map((s) => s.state)).toEqual([
      'done',
      'done',
      'not_started',
      'not_started',
    ])
  })

  it('blames no step when only saving the rows failed', () => {
    const steps = runSteps(
      config,
      { status: 'failed', error_code: 'output_column_mapping' },
      [log({ level: 'error', message: 'Column "x" does not map' })],
    )

    expect(steps.map((s) => s.state)).toEqual(['done', 'done', 'done', 'done'])
  })

  it('blames no step when the run was refused before the first one', () => {
    const steps = runSteps(
      config,
      { status: 'failed', error_code: 'invalid_configuration' },
      [
        log({
          level: 'error',
          message: 'Choose an available Python runtime before saving.',
        }),
      ],
    )

    expect(new Set(steps.map((s) => s.state))).toEqual(new Set(['not_started']))
  })

  it('pauses a waiting run on its prompt step', () => {
    const steps = runSteps(config, { status: 'waiting' }, [], {
      step_id: 'check_units',
    })

    expect(steps.map((s) => s.state)).toEqual([
      'done',
      'waiting',
      'not_started',
      'not_started',
    ])
  })
})

describe('runNumbers', () => {
  it('numbers the oldest run first', () => {
    const numbers = runNumbers([
      { id: 'b', started_at: '2026-09-02T00:00:00Z' },
      { id: 'a', started_at: '2026-09-01T00:00:00Z' },
    ])

    expect(numbers.get('a')).toBe(1)
    expect(numbers.get('b')).toBe(2)
  })
})

describe('runSteps with steps of every kind', () => {
  it('does not call an action done while a later step still waits', () => {
    const steps = runSteps(
      {
        steps: [
          { name: 'match', kind: 'sql' as const, statement: 'select 1' },
          {
            name: 'flag',
            kind: 'action' as const,
            action: { operation: 'flag_dataset_value', arguments: {} },
          },
          {
            name: 'check',
            kind: 'ask' as const,
            ask: { fields: [], askedUserIds: [] },
          },
        ],
      },
      { status: 'waiting' },
      [],
      { step_id: 'check' },
    )

    expect(steps.map((s) => s.state)).toEqual([
      'done',
      'not_started',
      'waiting',
    ])
    expect(steps[1].note).toBe('ELN action · Runs at the end')
  })

  it('names each step by its kind', () => {
    const steps = runSteps(
      {
        steps: [
          { name: 'analysis', kind: 'sql' as const, statement: 'select 1' },
          {
            name: 'join_plates',
            kind: 'plugin' as const,
            plugin: { operation: 'plugin.a.b', arguments: {} },
          },
          {
            name: 'check_join',
            kind: 'ask' as const,
            ask: { fields: [], askedUserIds: [] },
          },
          {
            name: 'tell',
            kind: 'notify' as const,
            notify: { subscriptionId: 's' },
          },
        ],
      },
      { status: 'succeeded' },
      [],
    )

    expect(steps.map((s) => s.kind)).toEqual([
      'SQL',
      'Plugin',
      'Ask a person',
      'Notify',
    ])
    expect(steps[1].note).toBe('Plugin')
  })
})
