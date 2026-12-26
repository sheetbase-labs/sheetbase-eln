import { describe, expect, it } from 'vitest'

import {
  validatePipelineConfig,
  validatePipelineRunRequest,
  validateConfirmAnswer,
  findPipelineConfirmStep,
  confirmNoAnswerOutcome,
  confirmExpiryHours,
} from './config'
import type {
  ParameterType,
  PipelineConfig,
  PipelinePluginStep,
  PipelineStep,
  PipelineStepConfirm,
} from './config'

const SQL = 'SELECT value * {{factor}} AS scaled FROM measurements'

function sqlStep(name: string, statement: string): PipelineStep {
  return { name, kind: 'sql', statement }
}

function validConfig(): PipelineConfig {
  return {
    configVersion: 2,
    mode: 'standard',
    description: 'normalize measurements',
    parameters: [
      { name: 'factor', type: 'decimal', required: true },
      { name: 'note', type: 'text', required: false, default: 'x' },
    ],
    inputs: [{ name: 'measurements', required: true }],
    steps: [sqlStep('analysis', SQL)],
    output: {
      mode: 'create',
      schemaVersionId: '11111111-1111-4111-8111-111111111111',
      datasetName: 'Scaled measurements',
      datasetLabel: 'pipeline output',
      fieldMapping: null,
    },
  }
}

describe('validatePipelineConfig', () => {
  it('accepts a well-formed configuration', () => {
    expect(validatePipelineConfig(validConfig())).toEqual([])
  })

  it('rejects a non-object configuration', () => {
    const errors = validatePipelineConfig(null)
    expect(errors.some((e) => e.code === 'invalid_shape')).toBe(true)
  })

  it('rejects an unsupported configVersion', () => {
    const errors = validatePipelineConfig({
      ...validConfig(),
      configVersion: 1,
    })

    expect(errors.some((e) => e.code === 'unsupported_config_version')).toBe(
      true,
    )
  })

  it('rejects duplicate parameter names', () => {
    const config = validConfig()
    config.parameters.push({ name: 'factor', type: 'text', required: false })
    const errors = validatePipelineConfig(config)
    expect(errors.some((e) => e.code === 'duplicate_name')).toBe(true)
  })

  it('rejects a required parameter with a default', () => {
    const config = validConfig()
    config.parameters[0] = {
      name: 'factor',
      type: 'decimal',
      required: true,
      default: 2,
    }
    const errors = validatePipelineConfig(config)
    expect(errors.some((e) => e.code === 'invalid_value')).toBe(true)
  })

  it('rejects a default that does not match its type', () => {
    const config = validConfig()
    config.parameters[1] = {
      name: 'note',
      type: 'text',
      required: false,
      default: 42,
    }
    const errors = validatePipelineConfig(config)
    expect(errors.some((e) => e.code === 'invalid_value')).toBe(true)
  })

  it('rejects an unknown step kind and a missing mode', () => {
    const config = {
      ...validConfig(),
      mode: 'expert',
      steps: [{ name: 'analysis', kind: 'javascript', statement: 'SELECT 1' }],
    }

    const errors = validatePipelineConfig(config)
    expect(errors.some((e) => e.code === 'unsupported_language')).toBe(true)
    expect(errors.some((e) => e.field === 'mode')).toBe(true)
  })

  it('rejects an empty statement', () => {
    const config = validConfig()
    config.steps = [sqlStep('analysis', '   ')]
    const errors = validatePipelineConfig(config)
    expect(errors.some((e) => e.field === 'steps[0].statement')).toBe(true)
  })

  it('rejects a list that is not one, and a step with settings of another kind', () => {
    expect(
      validatePipelineConfig({ ...validConfig(), steps: undefined }).map(
        (e) => e.field,
      ),
    ).toEqual(['steps'])

    const errors = validatePipelineConfig({
      ...validConfig(),
      steps: [
        { name: 'analysis', kind: 'sql', statement: 'SELECT 1', ask: {} },
        {
          name: 'tell',
          kind: 'notify',
          notify: { subscriptionId: '11111111-1111-4111-8111-111111111111' },
          onlyIfRows: true,
          note: 'x'.repeat(501),
        },
      ],
    })

    expect(errors.map((e) => e.field)).toEqual([
      'steps[0].ask',
      'steps[1].note',
      'steps[1].onlyIfRows',
    ])
  })

  it('rejects create output without a schema version or dataset name', () => {
    const config = validConfig()
    config.output.schemaVersionId = ''
    config.output.datasetName = ''
    const errors = validatePipelineConfig(config)
    expect(errors.some((e) => e.field === 'output.schemaVersionId')).toBe(true)
    expect(errors.some((e) => e.field === 'output.datasetName')).toBe(true)
  })

  it('rejects append output without a dataset id', () => {
    const config = validConfig()
    config.output.mode = 'append'
    config.output.datasetId = ''
    const errors = validatePipelineConfig(config)
    expect(errors.some((e) => e.field === 'output.datasetId')).toBe(true)
  })

  it('rejects an invalid input identifier', () => {
    const config = validConfig()
    config.inputs = [{ name: 'Bad Name!', required: true }]
    const errors = validatePipelineConfig(config)
    expect(errors.some((e) => e.code === 'invalid_value')).toBe(true)
  })

  it('keeps every parameter error in order while checking later sections', () => {
    const errors = validatePipelineConfig({
      ...validConfig(),
      parameters: [
        {
          name: 'factor',
          type: 'unsupported',
          required: true,
          default: 3,
          description: false,
        },
      ],
      output: { mode: 'create', datasetLabel: '' },
    })

    expect(errors.map(({ code, field }) => ({ code, field }))).toEqual([
      { code: 'invalid_value', field: 'parameters[0].type' },
      { code: 'invalid_value', field: 'parameters[0].default' },
      { code: 'invalid_value', field: 'parameters[0].default' },
      { code: 'invalid_value', field: 'parameters[0].description' },
      { code: 'invalid_value', field: 'output.schemaVersionId' },
      { code: 'invalid_value', field: 'output.datasetName' },
      { code: 'invalid_value', field: 'output.datasetLabel' },
    ])
  })

  it('accepts explicitly undefined optional authoring fields', () => {
    expect(
      validatePipelineConfig({
        ...validConfig(),
        description: undefined,
        pythonRequirements: undefined,
        parameters: [
          {
            name: 'factor',
            type: 'decimal',
            required: undefined,
            default: undefined,
            description: undefined,
          },
        ],
      }),
    ).toEqual([])
  })
})

describe('parameter value contracts', () => {
  const cases = [
    ['text', '', true],
    ['text', 1, false],
    ['integer', 1e100, true],
    ['integer', 1.5, false],
    ['integer', Infinity, false],
    ['decimal', 1.5, true],
    ['decimal', Infinity, false],
    ['decimal', NaN, false],
    ['boolean', false, true],
    ['boolean', 'false', false],
    ['date', '2026-99-99', true],
    ['date', '2026-1-1', false],
    ['timestamp', '2026-11-09', true],
    ['timestamp', 'not a date', false],
  ] satisfies Array<[ParameterType, string | number | boolean, boolean]>

  it.each(cases)(
    'validates %s value %s as %s across defaults, runs and answers',
    (type, value, valid) => {
      const config = validConfig()
      config.inputs = []
      config.parameters = [
        { name: 'value', type, required: false, default: value },
      ]

      expect(validatePipelineConfig(config).length === 0).toBe(valid)
      expect(
        validatePipelineRunRequest(config, { value }, {}).length === 0,
      ).toBe(valid)
      expect(
        validateConfirmAnswer(
          {
            fields: [{ key: 'value', label: 'Value', type }],
            askedUserIds: ['a'],
          },
          { decision: 'confirm', values: { value } },
        ) === null,
      ).toBe(valid)
    },
  )
})

describe('validatePipelineRunRequest', () => {
  const config = validConfig()

  it('accepts a fully-supplied request', () => {
    expect(
      validatePipelineRunRequest(
        config,
        { factor: 2.5, note: 'hello' },
        { measurements: '22222222-2222-4222-8222-222222222222' },
      ),
    ).toEqual([])
  })

  it('rejects an unknown parameter', () => {
    const errors = validatePipelineRunRequest(
      config,
      { factor: 1, bogus: 'x' },
      { measurements: '22222222-2222-4222-8222-222222222222' },
    )

    expect(errors.some((e) => e.message.includes('unknown parameter'))).toBe(
      true,
    )
  })

  it('rejects a missing required parameter', () => {
    const errors = validatePipelineRunRequest(
      config,
      {},
      { measurements: '22222222-2222-4222-8222-222222222222' },
    )

    expect(
      errors.some((e) => e.message.includes('missing required parameter')),
    ).toBe(true)
  })

  it('rejects a type mismatch', () => {
    const errors = validatePipelineRunRequest(
      config,
      { factor: 'not-a-number' },
      { measurements: '22222222-2222-4222-8222-222222222222' },
    )

    expect(errors.some((e) => e.message.includes('does not match'))).toBe(true)
  })

  it('rejects a missing input', () => {
    const errors = validatePipelineRunRequest(config, { factor: 1 }, {})
    expect(errors.some((e) => e.message.includes('missing input'))).toBe(true)
  })

  it('rejects an unknown input', () => {
    const errors = validatePipelineRunRequest(
      config,
      { factor: 1 },
      {
        measurements: '22222222-2222-4222-8222-222222222222',
        bogus: '22222222-2222-4222-8222-222222222222',
      },
    )

    expect(errors.some((e) => e.message.includes('unknown input'))).toBe(true)
  })
})

describe('Python and workflow configuration', () => {
  const runtime = 'sheetbase/python@sha256:' + 'a'.repeat(64)
  it('accepts pinned Python, a following SQL step and a notify step', () => {
    const config = validConfig()
    config.pythonRuntime = runtime
    config.steps = [
      {
        name: 'analysis',
        kind: 'python',
        statement:
          'def transform(inputs, parameters): return inputs["measurements"]',
      },
      sqlStep('scale', 'SELECT value FROM previous'),
      {
        name: 'tell_team',
        kind: 'notify',
        notify: { subscriptionId: '11111111-1111-4111-8111-111111111111' },
      },
    ]
    expect(validatePipelineConfig(config)).toEqual([])
  })
  it('rejects Python without an immutable runtime pin', () => {
    const config = validConfig()
    config.steps = [{ name: 'analysis', kind: 'python', statement: 'x = 1' }]
    expect(
      validatePipelineConfig(config).some(
        (error) => error.field === 'pythonRuntime',
      ),
    ).toBe(true)
  })
  it('accepts a version with no steps, datasets or analysis', () => {
    const config = validConfig()
    config.inputs = []
    config.steps = []
    config.output = { mode: 'none', datasetLabel: '' }
    expect(validatePipelineConfig(config)).toEqual([])
  })
  it('accepts skip-when-empty on data steps and notes on any step', () => {
    const config = validConfig()
    config.steps = [
      sqlStep('analysis', SQL),
      {
        name: 'flag',
        kind: 'sql',
        statement: 'SELECT * FROM previous WHERE scaled > 1',
        onlyIfRows: true,
        note: 'Only when something was scaled.',
      },
    ]
    expect(validatePipelineConfig(config)).toEqual([])
  })
  it('rejects too many steps', () => {
    const config = validConfig()
    config.steps = Array.from({ length: 51 }, (_, index) =>
      sqlStep(`s${index}`, 'SELECT 1'),
    )
    expect(validatePipelineConfig(config).map((e) => e.field)).toEqual([
      'steps',
    ])
  })
  it('rejects duplicate steps and the reserved previous input name', () => {
    const config = validConfig()
    config.inputs[0].name = 'previous'
    config.steps = [sqlStep('a', 'SELECT 1'), sqlStep('a', 'SELECT 2')]
    const errors = validatePipelineConfig(config)
    expect(errors.some((error) => error.field === 'inputs[0].name')).toBe(true)
    expect(errors.some((error) => error.code === 'duplicate_name')).toBe(true)
  })
})

describe('Plugin steps in the chain', () => {
  const pluginStep = (args: PipelinePluginStep['arguments']): PipelineStep => ({
    name: 'join_plates',
    kind: 'plugin',
    plugin: { operation: 'plugin.plate-tools.join', arguments: args },
  })

  it('accepts a plugin step that reads the result so far, an input and a setting', () => {
    const config = validConfig()
    config.steps.push(
      pluginStep({
        left: { $ref: 'previous' },
        right: { $ref: 'inputs.measurements' },
        key: { $ref: 'parameters.note' },
        suffix: '_b',
      }),
    )
    expect(validatePipelineConfig(config)).toEqual([])
  })
  it('accepts a plugin step between two ordinary steps and reading an earlier one', () => {
    const config = validConfig()
    config.steps.push(
      sqlStep('first', 'SELECT 1 AS a'),
      pluginStep({ left: { $ref: 'steps.first' } }),
      sqlStep('last', 'SELECT * FROM previous'),
    )
    expect(validatePipelineConfig(config)).toEqual([])
  })
  it('needs the plugin step it runs', () => {
    const config = {
      ...validConfig(),
      steps: [
        { name: 'p', kind: 'plugin' },
        {
          name: 'q',
          kind: 'plugin',
          plugin: { operation: 'sql.whatever', arguments: {} },
        },
      ],
    }

    const errors = validatePipelineConfig(config)
    expect(errors.map((e) => e.field)).toEqual([
      'steps[0].plugin',
      'steps[1].plugin',
    ])
  })
  it('lets a plugin step pause for a person, and checks the pause like any other', () => {
    const config = validConfig()
    config.steps = [
      pluginStep({ left: { $ref: 'previous' } }),
      {
        name: 'check_join',
        kind: 'ask',
        ask: {
          fields: [{ key: 'ok', label: 'OK', type: 'text', required: true }],
          askedUserIds: ['u-1'],
        },
      },
    ]
    expect(validatePipelineConfig(config)).toEqual([])
    config.steps[1] = {
      name: 'check_join',
      kind: 'ask',
      ask: { fields: [], askedUserIds: [] },
    }
    expect(validatePipelineConfig(config).map((e) => e.field)).toContain(
      'steps[1].ask.askedUserIds',
    )
  })
  it('refuses a reference it cannot read and a contract', () => {
    const config = {
      ...validConfig(),
      steps: [
        {
          ...pluginStep({
            a: { $ref: 'actions.x.rows' },
            b: { $ref: 'previous.extra' },
            c: { $ref: 'inputs' },
            d: { $ref: 'parameters.x.y' },
          }),
          contract: { input: { columns: [] }, output: { columns: [] } },
        },
      ],
    }

    const fields = validatePipelineConfig(config).map((e) => e.field)
    expect(fields).toEqual(
      expect.arrayContaining([
        'steps[0].contract',
        'steps[0].plugin.arguments.a',
        'steps[0].plugin.arguments.b',
        'steps[0].plugin.arguments.c',
        'steps[0].plugin.arguments.d',
      ]),
    )
  })
  it('does not let SQL or Python carry a plugin', () => {
    const config = {
      ...validConfig(),
      steps: [
        {
          name: 'p',
          kind: 'sql',
          statement: 'SELECT 1',
          plugin: { operation: 'plugin.a.b', arguments: {} },
        },
      ],
    }

    expect(validatePipelineConfig(config).map((e) => e.field)).toEqual([
      'steps[0].plugin',
    ])
  })

  it('retains forbidden own keys and extra keys on references', () => {
    const config = validConfig()
    config.steps = [
      pluginStep({
        ['__proto__']: 'forbidden',
        table: { $ref: 'previous', ['__proto__']: 'extra' },
      }),
    ]

    expect(validatePipelineConfig(config).map((error) => error.field)).toEqual([
      'steps[0].plugin.arguments',
      'steps[0].plugin.arguments.table',
    ])
  })
})

describe('Ask steps', () => {
  const ask: PipelineStepConfirm = {
    fields: [{ key: 'unit', label: 'Unit', type: 'text', required: true }],
    askedUserIds: ['chemist-a'],
    skipSteps: ['set_units'],
    noAnswer: 'apply',
    expiresHours: 48,
  }

  type AskSettings = Omit<PipelineStepConfirm, 'noAnswer'> & {
    noAnswer?: string
  }

  function askConfig(confirm: AskSettings = ask) {
    return {
      ...validConfig(),
      steps: [
        sqlStep(
          'units_shown',
          'SELECT batch, count(*) FROM measurements GROUP BY batch',
        ),
        { name: 'confirm_units', kind: 'ask', ask: confirm },
        sqlStep('set_units', 'SELECT batch FROM measurements'),
      ],
    }
  }

  it('accepts an ask step with a form, asked people and skip dependents', () => {
    expect(validatePipelineConfig(askConfig())).toEqual([])
  })

  it('needs people to ask, and a question no longer than a sentence or two', () => {
    const errors = validatePipelineConfig(
      askConfig({
        fields: [],
        askedUserIds: [],
        question: 'a'.repeat(301),
      }),
    ).map((e) => e.field)

    expect(errors).toEqual([
      'steps[1].ask.question',
      'steps[1].ask.askedUserIds',
    ])
  })

  it('accepts a plain question with nothing to fill in', () => {
    expect(
      validatePipelineConfig(
        askConfig({ ...ask, fields: [], question: 'Is this right?' }),
      ),
    ).toEqual([])
  })

  it('rejects an unknown no-answer outcome and an out-of-range expiry', () => {
    const errors = validatePipelineConfig(
      askConfig({ ...ask, noAnswer: 'ignore', expiresHours: 0 }),
    )

    expect(errors.some((e) => e.field === 'steps[1].ask.noAnswer')).toBe(true)
    expect(errors.some((e) => e.field === 'steps[1].ask.expiresHours')).toBe(
      true,
    )
  })

  it('rejects skipSteps that do not name another step', () => {
    for (const skip of ['nope', 'confirm_units']) {
      const errors = validatePipelineConfig(
        askConfig({ ...ask, skipSteps: [skip] }),
      )

      expect(errors.some((e) => e.field === 'steps[1].ask.skipSteps')).toBe(
        true,
      )
    }
  })

  it('finds the ask step and applies the DEC-08 defaults', () => {
    const config: PipelineConfig = {
      ...validConfig(),
      steps: [
        sqlStep('units_shown', 'SELECT 1'),
        { name: 'confirm_units', kind: 'ask', ask },
        sqlStep('set_units', 'SELECT 1'),
      ],
    }

    expect(findPipelineConfirmStep(config, 'set_units')).toBeNull()
    const step = findPipelineConfirmStep(config, 'confirm_units')
    expect(step?.name).toBe('confirm_units')
    const confirm = step!.ask
    expect(confirmNoAnswerOutcome(confirm)).toBe('apply')
    expect(confirmExpiryHours(confirm)).toBe(48)
    expect(
      confirmNoAnswerOutcome({ fields: confirm.fields, askedUserIds: ['a'] }),
    ).toBe('reask')
    expect(
      confirmExpiryHours({ fields: confirm.fields, askedUserIds: ['a'] }),
    ).toBe(24)
  })

  it('validates a recorded decision against the form', () => {
    const confirm: PipelineStepConfirm = {
      fields: [
        { key: 'unit', label: 'Unit', type: 'text', required: true },
        { key: 'note', label: 'Note', type: 'text' },
      ],
      askedUserIds: ['chemist-a'],
    }

    expect(validateConfirmAnswer(confirm, { decision: 'stop' })).toBeNull()
    expect(validateConfirmAnswer(confirm, { decision: 'skip' })).toBeNull()
    expect(
      validateConfirmAnswer(confirm, {
        decision: 'confirm',
        values: { unit: 'g/L' },
      }),
    ).toBeNull()
    expect(
      validateConfirmAnswer(confirm, { decision: 'confirm', values: {} }),
    ).toContain('missing required field')
    expect(
      validateConfirmAnswer(confirm, {
        decision: 'confirm',
        values: { unit: 5 },
      }),
    ).toContain('does not match')
    expect(validateConfirmAnswer(confirm, { decision: 'maybe' })).toContain(
      'decision',
    )
    expect(validateConfirmAnswer(confirm, null)).toContain('object')
  })
})

describe('Action steps', () => {
  it('checks action steps as the action list, by step name', () => {
    const config = {
      ...validConfig(),
      steps: [
        sqlStep('analysis', SQL),
        {
          name: 'post_note',
          kind: 'action',
          action: { operation: 'not-an-operation', arguments: {} },
        },
        { name: 'empty', kind: 'action' },
      ],
    }

    const fields = validatePipelineConfig(config).map((e) => e.field)
    expect(fields).toContain('steps[2].action')
    expect(fields).toContain('steps')
  })

  it('refuses an action or notification that reads a step by name', () => {
    const effects = (path: string) =>
      validatePipelineConfig({
        ...validConfig(),
        steps: [
          sqlStep('analysis', SQL),
          {
            name: 'plan',
            kind: 'action',
            action: {
              operation: 'create_study_task',
              arguments: { p_title: { $ref: path }, p_task_type: 'task' },
            },
          },
          {
            name: 'tell',
            kind: 'notify',
            notify: {
              subscriptionId: '11111111-1111-4111-8111-111111111111',
              payload: { rows: { $ref: path } },
            },
          },
        ],
      }).filter((error) => error.message.includes('steps.'))

    expect(effects('steps.analysis').map((error) => error.field)).toEqual([
      'steps[1].action',
      'steps[2].notify.payload',
    ])
    expect(effects('previous')).toEqual([])
  })
})

describe('Python requirements and contracts', () => {
  const RUNTIME = `registry.example/py@sha256:${'c'.repeat(64)}`

  function pythonConfig(extra: Partial<PipelineConfig> = {}): PipelineConfig {
    return {
      ...validConfig(),
      pythonRuntime: RUNTIME,
      steps: [
        {
          name: 'analysis',
          kind: 'python',
          statement: 'def transform(i, p): return []',
        },
      ],
      ...extra,
    }
  }

  it('accepts pinned requirements and a contract on a Python step', () => {
    expect(
      validatePipelineConfig(
        pythonConfig({
          pythonRequirements: ['scipy==1.15.3'],
          steps: [
            {
              name: 'analysis',
              kind: 'python',
              statement: 'def transform(i, p): return []',
              contract: { output: { columns: [{ name: 'a', type: 'text' }] } },
            },
          ],
        }),
      ),
    ).toEqual([])
  })

  it('refuses an unpinned requirement', () => {
    const errors = validatePipelineConfig(
      pythonConfig({ pythonRequirements: ['scipy>=1'] }),
    )

    expect(errors).toMatchObject([{ field: 'pythonRequirements' }])
  })

  it('refuses requirements when no step uses Python', () => {
    const errors = validatePipelineConfig({
      ...validConfig(),
      pythonRequirements: ['scipy==1.15.3'],
    })

    expect(errors.map((e) => e.field)).toEqual(['pythonRequirements'])
  })

  it('refuses a contract on a SQL step, and a malformed one on a Python step', () => {
    const steps = validatePipelineConfig({
      ...pythonConfig(),
      steps: [
        {
          name: 'tidy',
          kind: 'python',
          statement: 'def transform(i, p): return []',
          contract: { output: { columns: [{ name: 'a', type: 'float' }] } },
        },
        {
          name: 'plain',
          kind: 'sql',
          statement: 'select 1',
          contract: {},
        },
      ],
    })

    expect(steps.map((e) => e.field)).toEqual([
      'steps[0].contract',
      'steps[1].contract',
    ])
  })
})
