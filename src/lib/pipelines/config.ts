import { z } from 'zod'

import { validatePipelineActions } from './actions'
import { contractErrors, requirementErrors } from './python'
import { PARAMETER_TYPES } from './types'
import type { ParameterType } from './types'
import type { PythonContract } from './python'
import { t } from '#/copy'
import { parsePluginName } from '#/lib/extensions/points'
import { NO_CODE_KINDS, isNoCodeKind } from './no-code/forms'
import type { NoCodeForms, NoCodeKind } from './no-code/forms'
import { noCodeStepProblem } from './no-code/schema'
import { lakeProblem, remoteJobProblem } from './remote/settings'
import type { PipelineLake, PipelineRemoteJob } from './remote/settings'
import { webCallProblem } from './web-call'
import type { PipelineWebCall } from './web-call'

export const PIPELINE_CONFIG_VERSION = 2 as const

export { PARAMETER_TYPES, type ParameterType } from './types'

const parameterTypeSchema = z.enum(PARAMETER_TYPES)

export const INPUT_NAME_RE = /^[a-z][a-z0-9_]{0,47}$/
export const DATE_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/
export const MAX_PARAMETERS = 50
export const MAX_INPUTS = 10
export const MAX_STATEMENT_LENGTH = 20_000
export const MAX_STEPS = 50

export const MAX_MORE_OUTPUTS = 9

export const MAX_STEP_NOTE_LENGTH = 500

export const PIPELINE_STEP_KINDS = [
  ...NO_CODE_KINDS,
  'sql',
  'python',
  'plugin',
  'lakehouse',
  'remote_job',
  'web_call',
  'ask',
  'action',
  'notify',
] as const

export function stepRuns(
  kind: (typeof PIPELINE_STEP_KINDS)[number],
):
  | 'sql'
  | 'python'
  | 'plugin'
  | 'remote_job'
  | 'web_call'
  | 'ask'
  | 'action'
  | 'notify' {
  if (isNoCodeKind(kind) || kind === 'lakehouse') return 'sql'

  return kind
}

export const DATA_STEP_KINDS = [
  ...NO_CODE_KINDS,
  'sql',
  'python',
  'plugin',
  'lakehouse',
  'remote_job',
  'web_call',
] as const

const STEP_SETTING_KEYS = [
  'statement',
  'form',
  'contract',
  'plugin',
  'lake',
  'remoteJob',
  'webCall',
  'ask',
  'action',
  'notify',
] as const

const STEP_KIND_KEYS: Record<
  (typeof PIPELINE_STEP_KINDS)[number],
  ReadonlyArray<(typeof STEP_SETTING_KEYS)[number]>
> = {
  filter: ['statement', 'form'],
  join: ['statement', 'form'],
  calculate: ['statement', 'form'],
  check_ranges: ['statement', 'form'],
  flag: ['statement', 'form'],
  sql: ['statement'],
  python: ['statement', 'contract'],
  plugin: ['plugin'],
  lakehouse: ['statement', 'lake'],
  remote_job: ['remoteJob'],
  web_call: ['webCall'],
  ask: ['ask'],
  action: ['action'],
  notify: ['notify'],
}

const parameterValueSchemas = {
  text: z.string(),
  integer: z.number().refine(Number.isInteger),
  decimal: z.number(),
  boolean: z.boolean(),
  date: z.string().regex(DATE_RE),
  timestamp: z.string().refine((value) => !Number.isNaN(Date.parse(value))),
} satisfies Record<ParameterType, z.ZodType>

type ParameterValue = z.infer<(typeof parameterValueSchemas)[ParameterType]>

export interface PipelineParameter {
  name: string
  type: ParameterType
  required: boolean
  default?: z.core.util.JSONType
  description?: string
}

export interface PipelineInput {
  name: string
  required: boolean
  description?: string

  schemaId?: string

  /** The dataset it usually reads: a run that names no version reads its newest. */
  datasetId?: string
}

export interface PipelineOutput {
  mode: 'create' | 'append' | 'none'

  schemaVersionId?: string

  datasetId?: string

  datasetName?: string

  datasetLabel: string

  fieldMapping?: Record<string, string> | null

  from?: string
}

export function outputsOf(config: {
  output: PipelineOutput
  moreOutputs?: PipelineOutput[]
}): PipelineOutput[] {
  return [config.output, ...(config.moreOutputs ?? [])]
}

export function outputTarget<Raw>(raw: Raw): string | null {
  const parsed = rawOutputSchema.safeParse(raw)

  if (!parsed.success) return null
  const { mode, datasetId, datasetName, schemaVersionId } = parsed.data

  const id = z.string().safeParse(datasetId)
  const name = z.string().safeParse(datasetName)

  if (mode === 'append' && id.success) return `append:${id.data}`

  if (mode === 'create' && name.success)
    return `create:${z.string().safeParse(schemaVersionId).data ?? ''}:${name.data}`

  return null
}

export const CONFIRM_NO_ANSWER_OUTCOMES = ['reask', 'apply', 'fail'] as const

export type ConfirmNoAnswerOutcome = (typeof CONFIRM_NO_ANSWER_OUTCOMES)[number]

export const CONFIRM_DECISIONS = ['confirm', 'skip', 'stop'] as const

export type ConfirmDecision = (typeof CONFIRM_DECISIONS)[number]

export const DEFAULT_CONFIRM_EXPIRY_HOURS = 24
export const MAX_CONFIRM_EXPIRY_HOURS = 168
export const MAX_CONFIRM_FIELDS = 20
export const MAX_CONFIRM_QUESTION = 300
export const MAX_CONFIRM_ASKED_USERS = 50

export interface PipelineConfirmField {
  key: string
  label: string
  type: ParameterType
  required?: boolean

  options?: string[]
}

export interface PipelineStepConfirm {
  /** What the person is asked, in the words they read. */
  question?: string

  fields: PipelineConfirmField[]

  askedUserIds: string[]

  skipSteps?: string[]

  noAnswer?: ConfirmNoAnswerOutcome

  expiresHours?: number
}

export interface PipelinePluginStep {
  operation: string
  arguments: Record<string, z.core.util.JSONType>
}

export type { PipelineWebCall } from './web-call'

export interface PipelineStepAction {
  operation: string
  arguments: Record<string, z.core.util.JSONType>
  mode?: 'execute' | 'propose'

  forEach?: { $ref: string }
}

export interface PipelineStepNotify {
  subscriptionId: string
  payload?: Record<string, z.core.util.JSONType>
}

interface PipelineStepBase {
  name: string

  note?: string
}

interface PipelineDataStepBase extends PipelineStepBase {
  onlyIfRows?: boolean
}

export interface PipelineCodeStep extends PipelineDataStepBase {
  kind: 'sql' | 'python'
  statement: string

  contract?: PythonContract
}

export type PipelineNoCodeStep = {
  [K in NoCodeKind]: PipelineDataStepBase & {
    kind: K
    statement: string
    form: NoCodeForms[K]
  }
}[NoCodeKind]

export interface PipelinePluginDataStep extends PipelineDataStepBase {
  kind: 'plugin'
  plugin: PipelinePluginStep
}

export interface PipelineWebCallStep extends PipelineDataStepBase {
  kind: 'web_call'
  webCall: PipelineWebCall
}

export interface PipelineLakehouseStep extends PipelineDataStepBase {
  kind: 'lakehouse'
  statement: string
  lake: PipelineLake
}

export interface PipelineRemoteJobStep extends PipelineDataStepBase {
  kind: 'remote_job'
  remoteJob: PipelineRemoteJob
}

export interface PipelineAskStep extends PipelineStepBase {
  kind: 'ask'
  ask: PipelineStepConfirm
}

export interface PipelineActionStep extends PipelineStepBase {
  kind: 'action'
  action: PipelineStepAction
}

export interface PipelineNotifyStep extends PipelineStepBase {
  kind: 'notify'
  notify: PipelineStepNotify
}

export type PipelineDataStep =
  | PipelineCodeStep
  | PipelineNoCodeStep
  | PipelinePluginDataStep
  | PipelineLakehouseStep
  | PipelineRemoteJobStep
  | PipelineWebCallStep

export type PipelineStep =
  PipelineDataStep | PipelineAskStep | PipelineActionStep | PipelineNotifyStep

export type PipelineStepKind = PipelineStep['kind']

export const PIPELINE_MODES = ['simple', 'standard', 'advanced'] as const

export type PipelineMode = (typeof PIPELINE_MODES)[number]

export interface PipelineConfig {
  configVersion: typeof PIPELINE_CONFIG_VERSION
  mode: PipelineMode
  description?: string
  pythonRuntime?: string

  pythonRequirements?: string[]
  parameters: PipelineParameter[]
  inputs: PipelineInput[]

  steps: PipelineStep[]
  output: PipelineOutput

  moreOutputs?: PipelineOutput[]

  include?: PipelineInclude[]
}

export interface PipelineInclude {
  set: string
  parameters: string[]
}

export const PARAMETER_SET_KEY = /^[a-z][a-z0-9_-]{0,63}$/

export type ConfigError = {
  code:
    | 'invalid_shape'
    | 'unsupported_config_version'
    | 'invalid_value'
    | 'duplicate_name'
    | 'too_many'
    | 'unsupported_language'
    | 'missing_required'
  field: string
  message: string
}

const rawConfigSchema = z
  .looseObject({
    configVersion: z.unknown(),
    description: z.unknown(),
    parameters: z.unknown(),
    inputs: z.unknown(),
    mode: z.unknown(),
    steps: z.unknown(),
    pythonRuntime: z.unknown(),
    pythonRequirements: z.unknown(),
    output: z.unknown(),
    moreOutputs: z.unknown(),
    include: z.unknown(),
  })
  .partial()

const rawParameterSchema = z
  .looseObject({
    name: z.unknown(),
    type: z.unknown(),
    required: z.unknown(),
    default: z.unknown(),
    description: z.unknown(),
  })
  .partial()

const rawInputSchema = z
  .looseObject({
    name: z.unknown(),
    required: z.unknown(),
    datasetId: z.unknown(),
  })
  .partial()

const rawStepSchema = z
  .looseObject({
    name: z.unknown(),
    kind: z.unknown(),
    note: z.unknown(),
    onlyIfRows: z.unknown(),
    statement: z.unknown(),
    form: z.unknown(),
    contract: z.unknown(),
    plugin: z.unknown(),
    lake: z.unknown(),
    remoteJob: z.unknown(),
    webCall: z.unknown(),
    ask: z.unknown(),
    action: z.unknown(),
    notify: z.unknown(),
  })
  .partial()

const rawPluginSchema = z
  .looseObject({
    operation: z.unknown(),
    arguments: z.unknown(),
  })
  .partial()

const rawConfirmSchema = z
  .looseObject({
    question: z.unknown(),
    fields: z.unknown(),
    askedUserIds: z.unknown(),
    noAnswer: z.unknown(),
    expiresHours: z.unknown(),
    skipSteps: z.unknown(),
  })
  .partial()

const rawConfirmFieldSchema = z
  .looseObject({
    key: z.unknown(),
    label: z.unknown(),
    type: z.unknown(),
    required: z.unknown(),
    options: z.unknown(),
  })
  .partial()

const rawNotificationSchema = z
  .looseObject({
    subscriptionId: z.unknown(),
    payload: z.unknown(),
  })
  .partial()

const rawOutputSchema = z
  .looseObject({
    mode: z.unknown(),
    schemaVersionId: z.unknown(),
    datasetId: z.unknown(),
    datasetName: z.unknown(),
    datasetLabel: z.unknown(),
    fieldMapping: z.unknown(),
    from: z.unknown(),
  })
  .partial()

const rawReferenceEnvelopeSchema = z.looseObject({
  $ref: z.unknown().optional(),
})

const rawReferenceSchema = z.custom<z.infer<typeof rawReferenceEnvelopeSchema>>(
  (value) => rawReferenceEnvelopeSchema.safeParse(value).success,
)

const rawAnswerSchema = z
  .looseObject({
    decision: z.unknown(),
    values: z.unknown(),
  })
  .partial()

const rawValuesEnvelopeSchema = z.looseObject({})

const rawValuesSchema = z.custom<z.infer<typeof rawValuesEnvelopeSchema>>(
  (value) => rawValuesEnvelopeSchema.safeParse(value).success,
)

const identifierSchema = z.string().regex(INPUT_NAME_RE)
const inputNameSchema = identifierSchema.refine((name) => name !== 'previous')

const shortLabelSchema = z
  .string()
  .max(200)
  .refine((label) => label.trim().length > 0)

const statementSchema = z
  .string()
  .max(MAX_STATEMENT_LENGTH)
  .refine((statement) => statement.trim().length > 0)

const uuidSchema = z.string().regex(/^[0-9a-f-]{36}$/i)

function isUuid(v: unknown): v is string {
  return uuidSchema.safeParse(v).success
}

function push(
  errors: ConfigError[],
  code: ConfigError['code'],
  field: string,
  message: string,
): void {
  errors.push({ code, field, message })
}

const PLUGIN_STEP_REF_ROOTS = ['previous', 'parameters', 'inputs', 'steps']
const PLUGIN_STEP_REF_PART = /^[A-Za-z0-9_-]+$/

function validatePluginStep(
  errors: ConfigError[],
  step: z.infer<typeof rawStepSchema>,
  field: string,
): void {
  const decoded = rawPluginSchema.safeParse(step.plugin)

  const operation = decoded.success
    ? z.string().safeParse(decoded.data.operation)
    : null

  if (
    !decoded.success ||
    !operation?.success ||
    !parsePluginName(operation.data)
  ) {
    push(
      errors,
      'invalid_value',
      field,
      t('data.pipelineConfig.pluginStepNeedsPlugin'),
    )

    return
  }

  const argumentsObject = rawValuesSchema.safeParse(decoded.data.arguments)

  if (!argumentsObject.success) {
    push(
      errors,
      'invalid_shape',
      `${field}.arguments`,
      t('data.pipelineConfig.pluginStepArguments'),
    )

    return
  }

  for (const [key, value] of Object.entries(argumentsObject.data)) {
    if (['__proto__', 'constructor', 'prototype'].includes(key)) {
      push(
        errors,
        'invalid_value',
        `${field}.arguments`,
        t('data.pipelineConfig.pluginStepArguments'),
      )
      continue
    }

    const reference = rawReferenceSchema.safeParse(value)

    if (!reference.success || !Object.hasOwn(reference.data, '$ref')) continue
    const ref = z.string().safeParse(reference.data.$ref)
    const parts = ref.success ? ref.data.split('.') : []

    if (
      Object.keys(reference.data).length !== 1 ||
      !PLUGIN_STEP_REF_ROOTS.includes(parts[0] ?? '') ||
      parts.length > 2 ||
      parts.some((part) => !PLUGIN_STEP_REF_PART.test(part)) ||
      (parts[0] === 'previous') !== (parts.length === 1)
    )
      push(
        errors,
        'invalid_value',
        `${field}.arguments.${key}`,
        t('data.pipelineConfig.pluginStepReference'),
      )
  }
}

function outputErrors<Raw>(
  errors: ConfigError[],

  raw: Raw,
  field: string,
  dataSteps: Set<string>,
  options: { named: boolean },
): void {
  const parsedOutput = rawOutputSchema.safeParse(raw)

  if (!parsedOutput.success) {
    push(
      errors,
      'invalid_shape',
      field,
      t('data.pipelineConfig.outputMustObject'),
    )
  } else {
    const output = parsedOutput.data

    if (
      output.mode !== 'create' &&
      output.mode !== 'append' &&
      output.mode !== 'none'
    ) {
      push(
        errors,
        'invalid_value',
        `${field}.mode`,
        t('data.pipelineConfig.outputModeMustCreate'),
      )
    }

    if (output.mode === 'create') {
      if (!isUuid(output.schemaVersionId)) {
        push(
          errors,
          'invalid_value',
          `${field}.schemaVersionId`,
          t('data.pipelineConfig.createOutputRequiresValid'),
        )
      }

      if (!shortLabelSchema.safeParse(output.datasetName).success) {
        push(
          errors,
          'invalid_value',
          `${field}.datasetName`,
          t('data.pipelineConfig.createOutputRequiresDataset'),
        )
      }
    }

    if (output.mode === 'append') {
      if (!isUuid(output.datasetId)) {
        push(
          errors,
          'invalid_value',
          `${field}.datasetId`,
          t('data.pipelineConfig.appendOutputRequiresValid'),
        )
      }
    }

    if (
      output.mode !== 'none' &&
      !shortLabelSchema.safeParse(output.datasetLabel).success
    ) {
      push(
        errors,
        'invalid_value',
        `${field}.datasetLabel`,
        t('data.pipelineConfig.outputRequiresDatasetVersion'),
      )
    }

    if (
      output.fieldMapping !== undefined &&
      output.fieldMapping !== null &&
      !rawValuesSchema.safeParse(output.fieldMapping).success
    ) {
      push(
        errors,
        'invalid_shape',
        `${field}.fieldMapping`,
        'fieldMapping must be an object or null',
      )
    }
  }

  const fromValue = z.looseObject({ from: z.unknown() }).safeParse(raw)
    .data?.from

  const fromName = z.string().safeParse(fromValue)

  if (
    fromValue !== undefined &&
    !(fromName.success && dataSteps.has(fromName.data))
  )
    push(
      errors,
      'invalid_value',
      `${field}.from`,
      t('data.pipelineConfig.outputFromMustBeStep'),
    )

  if (options.named && fromValue === undefined)
    push(
      errors,
      'missing_required',
      `${field}.from`,
      t('data.pipelineConfig.outputFromRequired'),
    )
}

function includeErrors<Include, Parameters>(
  errors: ConfigError[],

  include: Include,

  parameters: Parameters,
): void {
  if (include === undefined) return

  if (!Array.isArray(include)) {
    push(
      errors,
      'invalid_shape',
      'include',
      t('data.pipelineConfig.includeMustBeList'),
    )

    return
  }

  const own = new Set<string>()

  if (Array.isArray(parameters))
    for (const entry of parameters) {
      const named = z.looseObject({ name: z.string() }).safeParse(entry)

      if (named.success) own.add(named.data.name)
    }

  const seen = new Set<string>()

  for (const [i, entry] of include.entries()) {
    const parsed = z
      .looseObject({ set: z.string(), parameters: z.array(z.string()) })
      .safeParse(entry)

    if (!parsed.success || !PARAMETER_SET_KEY.test(parsed.data.set)) {
      push(
        errors,
        'invalid_shape',
        `include[${i}]`,
        t('data.pipelineConfig.includeEntry'),
      )
      continue
    }

    if (seen.has(parsed.data.set))
      push(
        errors,
        'duplicate_name',
        `include[${i}]`,
        t('data.pipelineConfig.includeTwice'),
      )

    seen.add(parsed.data.set)

    if (parsed.data.parameters.some((name) => !own.has(name)))
      push(
        errors,
        'invalid_value',
        `include[${i}].parameters`,
        t('data.pipelineConfig.includeParameterMissing'),
      )
  }
}

function dataStepNames<Steps>(steps: Steps): Set<string> {
  const names = new Set<string>()

  if (!Array.isArray(steps)) return names

  for (const step of steps) {
    const parsed = z
      .looseObject({ name: z.string(), kind: z.string() })
      .safeParse(step)

    if (parsed.success && DATA_STEP_KINDS.some((k) => k === parsed.data.kind))
      names.add(parsed.data.name)
  }

  return names
}

export function validatePipelineConfig<Configuration>(
  configuration: Configuration,
): ConfigError[] {
  const decoded = rawConfigSchema.safeParse(configuration)
  const errors: ConfigError[] = []

  if (!decoded.success) {
    push(
      errors,
      'invalid_shape',
      'configuration',
      t('data.pipelineConfig.configurationMustObject'),
    )

    return errors
  }

  const v = decoded.data

  if (v.configVersion !== PIPELINE_CONFIG_VERSION) {
    push(
      errors,
      'unsupported_config_version',
      'configVersion',
      `configVersion must be ${PIPELINE_CONFIG_VERSION}`,
    )
  }

  if (
    v.description !== undefined &&
    v.description !== null &&
    !z.string().max(2000).safeParse(v.description).success
  ) {
    push(
      errors,
      'invalid_value',
      'description',
      'description must be a string of at most 2000 characters',
    )
  }

  if (!Array.isArray(v.parameters)) {
    push(
      errors,
      'invalid_shape',
      'parameters',
      t('data.pipelineConfig.parametersMustArray'),
    )
  } else {
    if (v.parameters.length > MAX_PARAMETERS) {
      push(
        errors,
        'too_many',
        'parameters',
        `at most ${MAX_PARAMETERS} parameters are allowed`,
      )
    }

    const names = new Set<string>()
    v.parameters.forEach((value, index) => {
      const field = `parameters[${index}]`
      const parameter = rawParameterSchema.safeParse(value)

      if (!parameter.success) {
        push(
          errors,
          'invalid_shape',
          field,
          t('data.pipelineConfig.eachParameterMustObject'),
        )

        return
      }

      const raw = parameter.data
      const parsedName = inputNameSchema.safeParse(raw.name)

      if (!parsedName.success) {
        push(
          errors,
          'invalid_value',
          `${field}.name`,
          t('data.pipelineConfig.parameterNameMustLowercase'),
        )

        return
      }

      const name = parsedName.data

      if (names.has(name)) {
        push(
          errors,
          'duplicate_name',
          `${field}.name`,
          `parameter name is duplicated: ${name}`,
        )

        return
      }

      names.add(name)

      const parameterType = parameterTypeSchema.safeParse(raw.type)

      if (!parameterType.success) {
        push(
          errors,
          'invalid_value',
          `${field}.type`,
          `parameter ${name} has an unsupported type`,
        )
      }

      if (
        raw.required !== undefined &&
        raw.required !== null &&
        !z.boolean().safeParse(raw.required).success
      ) {
        push(
          errors,
          'invalid_value',
          `${field}.required`,
          `parameter ${name} required must be a boolean`,
        )
      }

      const required = raw.required === true

      if (raw.default !== undefined && raw.default !== null && required) {
        push(
          errors,
          'invalid_value',
          `${field}.default`,
          `required parameter ${name} cannot declare a default`,
        )
      }

      if (
        raw.default !== undefined &&
        raw.default !== null &&
        (!parameterType.success ||
          !valueMatchesType(raw.default, parameterType.data))
      ) {
        push(
          errors,
          'invalid_value',
          `${field}.default`,
          `parameter ${name} default does not match its type`,
        )
      }

      if (
        raw.description !== undefined &&
        raw.description !== null &&
        !z.string().safeParse(raw.description).success
      ) {
        push(
          errors,
          'invalid_value',
          `${field}.description`,
          t('data.pipelineConfig.descriptionMustString'),
        )
      }
    })
  }

  if (!Array.isArray(v.inputs)) {
    push(
      errors,
      'invalid_shape',
      'inputs',
      t('data.pipelineConfig.inputsMustArray'),
    )
  } else {
    if (v.inputs.length > MAX_INPUTS) {
      push(
        errors,
        'invalid_shape',
        'inputs',
        `inputs must contain between 0 and ${MAX_INPUTS} entries`,
      )
    }

    const names = new Set<string>()
    v.inputs.forEach((value, index) => {
      const field = `inputs[${index}]`
      const input = rawInputSchema.safeParse(value)

      if (!input.success) {
        push(
          errors,
          'invalid_shape',
          field,
          t('data.pipelineConfig.eachInputMustObject'),
        )

        return
      }

      const raw = input.data
      const parsedName = inputNameSchema.safeParse(raw.name)

      if (!parsedName.success) {
        push(
          errors,
          'invalid_value',
          `${field}.name`,
          t('data.pipelineConfig.inputNameMustLowercase'),
        )

        return
      }

      const name = parsedName.data

      if (names.has(name)) {
        push(
          errors,
          'duplicate_name',
          `${field}.name`,
          `input name is duplicated: ${name}`,
        )

        return
      }

      names.add(name)

      if (
        raw.required !== undefined &&
        raw.required !== null &&
        !z.boolean().safeParse(raw.required).success
      ) {
        push(
          errors,
          'invalid_value',
          `${field}.required`,
          `input ${name} required must be a boolean`,
        )
      }

      if (raw.datasetId !== undefined && !isUuid(raw.datasetId))
        push(
          errors,
          'invalid_value',
          `${field}.datasetId`,
          t('data.pipelineConfig.inputDatasetUnknown', { name }),
        )
    })
  }

  if (!z.enum(PIPELINE_MODES).safeParse(v.mode).success) {
    push(errors, 'invalid_value', 'mode', t('data.pipelineConfig.chooseMode'))
  }

  const steps = validateSteps(errors, v)

  const usesPython = steps.some((step) => step.kind === 'python')

  if (
    usesPython &&
    !z
      .string()
      .regex(/^[a-z0-9][a-z0-9./:_-]*@sha256:[a-f0-9]{64}$/)
      .safeParse(v.pythonRuntime).success
  ) {
    push(
      errors,
      'missing_required',
      'pythonRuntime',
      t('data.pipelineConfig.chooseAvailablePythonRuntime'),
    )
  }

  if (v.pythonRequirements !== undefined) {
    if (!usesPython)
      push(
        errors,
        'invalid_value',
        'pythonRequirements',
        t('data.pipelineConfig.packageRequirementsApplyOnly'),
      )

    for (const message of requirementErrors(v.pythonRequirements))
      push(errors, 'invalid_value', 'pythonRequirements', message)
  }

  includeErrors(errors, v.include, v.parameters)

  const dataSteps = dataStepNames(v.steps)
  outputErrors(errors, v.output, 'output', dataSteps, { named: false })

  if (v.moreOutputs !== undefined) {
    if (!Array.isArray(v.moreOutputs)) {
      push(
        errors,
        'invalid_shape',
        'moreOutputs',
        t('data.pipelineConfig.moreOutputsMustBeList'),
      )
    } else {
      if (v.moreOutputs.length > MAX_MORE_OUTPUTS)
        push(
          errors,
          'too_many',
          'moreOutputs',
          t('data.pipelineConfig.tooManyOutputs', { count: MAX_MORE_OUTPUTS }),
        )

      const targets = new Set<string>()

      for (const [i, more] of v.moreOutputs.entries()) {
        outputErrors(errors, more, `moreOutputs[${i}]`, dataSteps, {
          named: true,
        })
        const target = outputTarget(more)

        if (target !== null && targets.has(target))
          push(
            errors,
            'duplicate_name',
            `moreOutputs[${i}]`,
            t('data.pipelineConfig.outputTargetTwice'),
          )

        if (target !== null) targets.add(target)
      }

      const primary = outputTarget(v.output)

      if (primary !== null && targets.has(primary))
        push(
          errors,
          'duplicate_name',
          'output',
          t('data.pipelineConfig.outputTargetTwice'),
        )
    }
  }

  return errors
}

interface DecodedStep {
  index: number
  kind: string
  name: string
  raw: z.infer<typeof rawStepSchema>
}

function validateSteps(
  errors: ConfigError[],
  config: z.infer<typeof rawConfigSchema>,
): DecodedStep[] {
  const value = config.steps

  if (!Array.isArray(value)) {
    push(
      errors,
      'invalid_shape',
      'steps',
      t('data.pipelineConfig.stepsMustArray'),
    )

    return []
  }

  if (value.length > MAX_STEPS) {
    push(
      errors,
      'too_many',
      'steps',
      t('data.pipelineConfig.tooManySteps', { MAX_STEPS }),
    )

    return []
  }

  const parameterNames = (
    Array.isArray(config.parameters) ? config.parameters : []
  ).flatMap((entry) => {
    const parameter = rawParameterSchema.safeParse(entry)

    const name = z.string().safeParse(parameter.success && parameter.data.name)

    return name.success ? [name.data] : []
  })

  const decoded: DecodedStep[] = []
  const names = new Set<string>()
  const actions: unknown[] = []
  const notifyTargets = new Set<string>()

  for (const [index, entry] of value.entries()) {
    const field = `steps[${index}]`
    const parsed = rawStepSchema.safeParse(entry)

    const name = parsed.success
      ? inputNameSchema.safeParse(parsed.data.name)
      : null

    if (!parsed.success || !name?.success) {
      push(
        errors,
        'invalid_value',
        field,
        t('data.pipelineConfig.eachStepNeedsLowercase'),
      )
      continue
    }

    const step = parsed.data

    if (names.has(name.data))
      push(
        errors,
        'duplicate_name',
        `${field}.name`,
        t('data.pipelineConfig.stepNamesMustUnique'),
      )
    names.add(name.data)

    const kind = z.enum(PIPELINE_STEP_KINDS).safeParse(step.kind)

    if (!kind.success) {
      push(
        errors,
        'unsupported_language',
        `${field}.kind`,
        t('data.pipelineConfig.chooseStepKind'),
      )
      continue
    }

    decoded.push({ index, kind: kind.data, name: name.data, raw: step })

    if (
      step.note !== undefined &&
      !z.string().max(MAX_STEP_NOTE_LENGTH).safeParse(step.note).success
    )
      push(
        errors,
        'invalid_value',
        `${field}.note`,
        t('data.pipelineConfig.stepNoteTooLong', { MAX_STEP_NOTE_LENGTH }),
      )

    const isData = DATA_STEP_KINDS.some((dataKind) => dataKind === kind.data)

    if (step.onlyIfRows !== undefined) {
      if (!isData)
        push(
          errors,
          'invalid_value',
          `${field}.onlyIfRows`,
          t('data.pipelineConfig.onlyIfRowsDataSteps'),
        )
      else if (!z.boolean().safeParse(step.onlyIfRows).success)
        push(
          errors,
          'invalid_value',
          `${field}.onlyIfRows`,
          t('data.pipelineConfig.requiredMustBoolean'),
        )
    }

    const allowed = new Set(STEP_KIND_KEYS[kind.data])

    for (const key of STEP_SETTING_KEYS)
      if (step[key] !== undefined && !allowed.has(key))
        push(
          errors,
          'invalid_value',
          `${field}.${key}`,
          key === 'contract'
            ? t('data.pipelineConfig.dataContractAppliesPython')
            : t('data.pipelineConfig.settingNotForKind', { key }),
        )

    switch (kind.data) {
      case 'filter':
      case 'join':
      case 'calculate':
      case 'check_ranges':
      case 'flag': {
        const form = z.json().safeParse(step.form)
        const statement = z.json().safeParse(step.statement)

        const problem = noCodeStepProblem(
          kind.data,
          form.success ? form.data : null,
          statement.success ? statement.data : null,
        )

        if (problem)
          push(
            errors,
            'invalid_value',
            `${field}.${problem.field}`,
            problem.message,
          )
        break
      }

      case 'sql':
      case 'python':
        if (!statementSchema.safeParse(step.statement).success)
          push(
            errors,
            'invalid_value',
            `${field}.statement`,
            t('data.pipelineConfig.stepCodeMustContain'),
          )

        if (kind.data === 'python' && step.contract !== undefined)
          for (const message of contractErrors(step.contract))
            push(errors, 'invalid_value', `${field}.contract`, message)
        break
      case 'plugin':
        validatePluginStep(errors, step, `${field}.plugin`)
        break
      case 'lakehouse': {
        if (!statementSchema.safeParse(step.statement).success)
          push(
            errors,
            'invalid_value',
            `${field}.statement`,
            t('data.pipelineConfig.stepCodeMustContain'),
          )

        const problem = lakeProblem(step.lake)

        if (problem)
          push(
            errors,
            problem === 'invalid' ? 'invalid_shape' : 'invalid_value',
            `${field}.lake`,
            t(`features.pipelineRemote.problems.lake.${problem}`),
          )
        break
      }

      case 'remote_job': {
        const problem = remoteJobProblem(step.remoteJob)

        if (problem)
          push(
            errors,
            problem === 'invalid' ? 'invalid_shape' : 'invalid_value',
            problem === 'invalid'
              ? `${field}.remoteJob`
              : `${field}.remoteJob.${problem === 'limit' ? 'limitMinutes' : problem}`,
            t(`features.pipelineRemote.problems.job.${problem}`),
          )
        break
      }

      case 'web_call': {
        const problem = webCallProblem(step.webCall, parameterNames)

        if (problem)
          push(
            errors,
            'invalid_value',
            problem.field
              ? `${field}.webCall.${problem.field}`
              : `${field}.webCall`,
            problem.message,
          )
        break
      }

      case 'ask':
        validateConfirmStep(
          errors,
          rawConfirmSchema.safeParse(step.ask),
          `${field}.ask`,
        )
        break
      case 'action': {
        const action = rawValuesSchema.safeParse(step.action)

        if (!action.success)
          push(
            errors,
            'invalid_shape',
            `${field}.action`,
            t('data.pipelineConfig.actionStepNeedsAction'),
          )
        else {
          actions.push({ ...action.data, name: name.data })
          checkEffectReads(errors, action.data, `${field}.action`)
        }

        break
      }

      case 'notify': {
        const notify = rawNotificationSchema.safeParse(step.notify)

        if (!notify.success || !isUuid(notify.data.subscriptionId))
          push(
            errors,
            'invalid_value',
            `${field}.notify`,
            t('data.pipelineConfig.chooseWebhookDestination'),
          )
        else if (notifyTargets.has(notify.data.subscriptionId))
          push(
            errors,
            'duplicate_name',
            `${field}.notify`,
            t('data.pipelineConfig.webhookDestinationsMustUnique'),
          )
        else {
          notifyTargets.add(notify.data.subscriptionId)

          if (
            notify.data.payload !== undefined &&
            !rawValuesSchema.safeParse(notify.data.payload).success
          )
            push(
              errors,
              'invalid_shape',
              `${field}.notify.payload`,
              t('data.pipelineConfig.webhookPayloadMustJson'),
            )
          else
            checkEffectReads(
              errors,
              notify.data.payload,
              `${field}.notify.payload`,
            )
        }

        break
      }
    }
  }

  for (const step of decoded) {
    if (step.kind !== 'ask') continue
    const ask = rawConfirmSchema.safeParse(step.raw.ask)

    if (!ask.success || !Array.isArray(ask.data.skipSteps)) continue

    for (const skip of ask.data.skipSteps) {
      const skipName = z.string().safeParse(skip)

      if (!skipName.success) continue

      if (!names.has(skipName.data) || skipName.data === step.name)
        push(
          errors,
          'invalid_value',
          `steps[${step.index}].ask.skipSteps`,
          `skipSteps must name another step in this version: ${skipName.data}`,
        )
    }
  }

  if (actions.length > 0)
    for (const message of validatePipelineActions(actions))
      push(errors, 'invalid_value', 'steps', message)

  return decoded
}

/** An action or notification runs after the data steps, so it can't read one by name. */
function checkEffectReads<Values>(
  errors: ConfigError[],
  values: Values,
  field: string,
): void {
  const read = /"\$ref":"steps\.([^".]+)/.exec(JSON.stringify(values))

  if (read)
    push(
      errors,
      'invalid_value',
      field,
      t('data.pipelineConfig.effectReadsStep', { step: read[1] }),
    )
}

function validateConfirmStep(
  errors: ConfigError[],
  decoded: z.ZodSafeParseResult<z.infer<typeof rawConfirmSchema>>,
  field: string,
): void {
  if (!decoded.success) {
    push(
      errors,
      'invalid_shape',
      field,
      t('data.pipelineConfig.confirmStepNeedsForm'),
    )

    return
  }

  const raw = decoded.data

  if (
    raw.question !== undefined &&
    !z.string().max(MAX_CONFIRM_QUESTION).safeParse(raw.question).success
  )
    push(
      errors,
      'invalid_value',
      `${field}.question`,
      t('data.pipelineConfig.questionLength', { MAX_CONFIRM_QUESTION }),
    )

  if (!Array.isArray(raw.fields) || raw.fields.length > MAX_CONFIRM_FIELDS) {
    push(
      errors,
      'invalid_shape',
      `${field}.fields`,
      t('data.pipelineConfig.decisionFormNeedsBetween', { MAX_CONFIRM_FIELDS }),
    )
  } else {
    const keys = new Set<string>()
    raw.fields.forEach((value, fieldIndex) => {
      const path = `${field}.fields[${fieldIndex}]`
      const parsedField = rawConfirmFieldSchema.safeParse(value)

      const key = parsedField.success
        ? identifierSchema.safeParse(parsedField.data.key)
        : null

      if (!parsedField.success || !key?.success) {
        push(
          errors,
          'invalid_value',
          `${path}.key`,
          t('data.pipelineConfig.eachFormFieldNeeds'),
        )

        return
      }

      const rawField = parsedField.data

      if (keys.has(key.data))
        push(
          errors,
          'duplicate_name',
          `${path}.key`,
          `form field key is duplicated: ${key.data}`,
        )
      keys.add(key.data)

      if (!shortLabelSchema.safeParse(rawField.label).success)
        push(
          errors,
          'invalid_value',
          `${path}.label`,
          t('data.pipelineConfig.eachFormFieldNeeds2'),
        )

      if (!parameterTypeSchema.safeParse(rawField.type).success)
        push(
          errors,
          'invalid_value',
          `${path}.type`,
          t('data.pipelineConfig.chooseSupportedFieldType'),
        )

      if (
        rawField.required !== undefined &&
        !z.boolean().safeParse(rawField.required).success
      )
        push(
          errors,
          'invalid_value',
          `${path}.required`,
          t('data.pipelineConfig.requiredMustBoolean'),
        )

      if (
        rawField.options !== undefined &&
        !z
          .array(
            z
              .string()
              .max(100)
              .refine((option) => option.trim().length > 0),
          )
          .min(1)
          .max(50)
          .safeParse(rawField.options).success
      )
        push(
          errors,
          'invalid_value',
          `${path}.options`,
          'options must be 1–50 short labels.',
        )
    })
  }

  if (
    !z
      .array(z.string().refine((userId) => userId.trim().length > 0))
      .min(1)
      .max(MAX_CONFIRM_ASKED_USERS)
      .safeParse(raw.askedUserIds).success
  ) {
    push(
      errors,
      'invalid_shape',
      `${field}.askedUserIds`,
      t('data.pipelineConfig.askBetween1People', { MAX_CONFIRM_ASKED_USERS }),
    )
  }

  if (
    raw.noAnswer !== undefined &&
    !z.enum(CONFIRM_NO_ANSWER_OUTCOMES).safeParse(raw.noAnswer).success
  ) {
    push(
      errors,
      'invalid_value',
      `${field}.noAnswer`,
      t('data.pipelineConfig.chooseStopReAsk'),
    )
  }

  if (
    raw.expiresHours !== undefined &&
    !z
      .number()
      .int()
      .min(1)
      .max(MAX_CONFIRM_EXPIRY_HOURS)
      .safeParse(raw.expiresHours).success
  ) {
    push(
      errors,
      'invalid_value',
      `${field}.expiresHours`,
      `expiresHours must be a whole number between 1 and ${MAX_CONFIRM_EXPIRY_HOURS}.`,
    )
  }

  if (
    raw.skipSteps !== undefined &&
    !z.array(identifierSchema).safeParse(raw.skipSteps).success
  ) {
    push(
      errors,
      'invalid_value',
      `${field}.skipSteps`,
      'skipSteps must be a list of lowercase step identifiers.',
    )
  }
}

export function configErrorsToMessage(errors: ConfigError[]): string | null {
  if (errors.length === 0) return null

  return errors[0].message
}

export function findPipelineConfirmStep(
  config: PipelineConfig,
  stepName: string,
): PipelineAskStep | null {
  const step = config.steps.find((entry) => entry.name === stepName)

  return step?.kind === 'ask' ? step : null
}

export function pipelineDataSteps(config: PipelineConfig): PipelineDataStep[] {
  return config.steps.filter((step): step is PipelineDataStep =>
    DATA_STEP_KINDS.some((kind) => kind === step.kind),
  )
}

export function pipelineActionSteps(
  config: PipelineConfig,
): Array<PipelineStepAction & { name: string }> {
  return config.steps.flatMap((step) =>
    step.kind === 'action' ? [{ name: step.name, ...step.action }] : [],
  )
}

export function pipelineNotifySteps(
  config: PipelineConfig,
): Array<PipelineStepNotify & { name: string }> {
  return config.steps.flatMap((step) =>
    step.kind === 'notify' ? [{ name: step.name, ...step.notify }] : [],
  )
}

export function confirmNoAnswerOutcome(
  confirm: PipelineStepConfirm,
): ConfirmNoAnswerOutcome {
  return confirm.noAnswer ?? 'reask'
}

export function confirmExpiryHours(confirm: PipelineStepConfirm): number {
  return confirm.expiresHours ?? DEFAULT_CONFIRM_EXPIRY_HOURS
}

export function validateConfirmAnswer<Input>(
  confirm: PipelineStepConfirm,

  input: Input,
): string | null {
  const decoded = rawAnswerSchema.safeParse(input)

  if (!decoded.success) return t('data.pipelineConfig.answerMustObjectDecision')

  const answer = decoded.data

  if (!z.enum(CONFIRM_DECISIONS).safeParse(answer.decision).success)
    return t('data.pipelineConfig.decisionMustConfirmSkip')
  const values = rawValuesSchema.optional().safeParse(answer.values)

  if (!values.success) return t('data.pipelineConfig.valuesMustObject')

  if (answer.decision !== 'confirm') return null
  const supplied = values.data ?? {}

  for (const field of confirm.fields) {
    const present = field.key in supplied

    if (!present) {
      if (field.required) return `missing required field: ${field.key}`
      continue
    }

    if (!valueMatchesType(supplied[field.key], field.type))
      return `field ${field.key} does not match its declared type`
  }

  return null
}

export interface ResolvedRunRequest {
  parameters: Record<string, z.core.util.JSONType>
  inputVersions: Record<string, string>
}

export function validatePipelineRunRequest<RawParameters, RawInputVersions>(
  config: PipelineConfig,

  rawParameters: RawParameters,

  rawInputVersions: RawInputVersions,
): ConfigError[] {
  const parsedParameters = rawValuesSchema.safeParse(rawParameters)
  const parsedInputVersions = rawValuesSchema.safeParse(rawInputVersions)
  const errors: ConfigError[] = []

  if (!parsedParameters.success) {
    push(
      errors,
      'invalid_shape',
      'parameters',
      t('data.pipelineConfig.parametersMustObject'),
    )

    return errors
  }

  if (!parsedInputVersions.success) {
    push(
      errors,
      'invalid_shape',
      'input_versions',
      'input_versions must be an object',
    )

    return errors
  }

  const parameters = parsedParameters.data
  const inputVersions = parsedInputVersions.data
  const declared = new Map(config.parameters.map((p) => [p.name, p]))

  for (const [key, value] of Object.entries(parameters)) {
    const param = declared.get(key)

    if (!param) {
      push(
        errors,
        'invalid_value',
        `parameters.${key}`,
        `unknown parameter: ${key}`,
      )
    } else if (!valueMatchesType(value, param.type)) {
      push(
        errors,
        'invalid_value',
        `parameters.${key}`,
        `parameter ${key} does not match its declared type`,
      )
    }
  }

  for (const param of config.parameters) {
    if (param.required && !(param.name in parameters)) {
      push(
        errors,
        'missing_required',
        `parameters.${param.name}`,
        `missing required parameter: ${param.name}`,
      )
    }
  }

  const inputNames = new Set(config.inputs.map((i) => i.name))

  for (const [key, value] of Object.entries(inputVersions)) {
    if (!inputNames.has(key)) {
      push(
        errors,
        'invalid_value',
        `input_versions.${key}`,
        `unknown input: ${key}`,
      )
    } else if (!isUuid(value)) {
      push(
        errors,
        'invalid_value',
        `input_versions.${key}`,
        `input ${key} must be a Dataset Version id`,
      )
    }
  }

  for (const input of config.inputs) {
    if (!(input.name in inputVersions)) {
      push(
        errors,
        'missing_required',
        `input_versions.${input.name}`,
        `missing input: ${input.name}`,
      )
    }
  }

  return errors
}

function valueMatchesType(
  value: unknown,
  type: ParameterType,
): value is ParameterValue {
  const parameterType = parameterTypeSchema.safeParse(type)

  return (
    parameterType.success &&
    parameterValueSchemas[parameterType.data].safeParse(value).success
  )
}
