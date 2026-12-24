import { z } from 'zod'

import type { ExtensionDataContributions } from './data-points'

export const EXTENSION_RUNNER_POINTS = [
  'operations',
  'analysis-kinds',
  'pipeline-steps',
  'calculators',
  'checks',
  'search-providers',
  'connectors',
  'publishers',
  'notification-channels',
  'importers',
  'exporters',
  'previews',
  'sameness-keys',
  'event-hooks',
  'record-hooks',
  'instrument-parsers',
  'label-formats',
  'barcode-formats',
  'storage-rules',
] as const

/** Every place a plugin can add to. */
export const EXTENSION_PLACES = [
  ...EXTENSION_RUNNER_POINTS,
  'blocks',
  'panels',
  'table-cells',
  'columns',
  'row-actions',
  'field-types',

  'pages',
  'settings-pages',
  'dashboard-widgets',
  'report-sections',
  'record-actions',
  'block-actions',
  'slash-commands',
  'assistant-knowledge',
] as const

export type ExtensionRunnerPoint = (typeof EXTENSION_PLACES)[number]

export function isRunnerPoint(value: string): value is ExtensionRunnerPoint {
  return z.enum(EXTENSION_PLACES).safeParse(value).success
}

export const EXTENSION_FIELD_TYPES = [
  'text',
  'number',
  'integer',
  'boolean',
  'date',
  'json',
] as const

export type ExtensionFieldType = (typeof EXTENSION_FIELD_TYPES)[number]

export interface ExtensionField {
  name: string
  type: ExtensionFieldType
  required: boolean
  description?: string

  label?: string

  unit?: string
}

export interface ExtensionRunner {
  kind: 'python'
  entry: string
}

export interface ExtensionOperationDeclaration {
  id: string
  title: string

  description: string

  access: 'read' | 'write'
  inputs: ExtensionField[]
  outputs: ExtensionField[]

  settings?: ExtensionOperationSetting[]
  runner: ExtensionRunner
}

export interface ExtensionOperationSetting {
  name: string
  label: string
  secret: boolean
  required: boolean
}

export const MAX_OPERATION_SETTINGS = 8

export const EXTENSION_CHART_TYPES = [
  'line',
  'scatter',
  'bar',
  'box',
  'histogram',
  'heatmap',
] as const

/** Chart types that read one number column and need no X column. */
export const EXTENSION_CHART_TYPES_WITHOUT_X: readonly ExtensionChartType[] = [
  'box',
  'histogram',
]

export type ExtensionChartType = (typeof EXTENSION_CHART_TYPES)[number]

export interface ExtensionAnalysisColumn {
  name: string
  type: 'number' | 'text'
}

export interface ExtensionAnalysisKindDeclaration {
  id: string
  title: string
  description?: string

  inputs: Array<{
    name: string
    label: string
    type: 'number' | 'category'
    required: boolean
  }>

  runner: ExtensionRunner
  result: {
    columns: ExtensionAnalysisColumn[]
    chart?: {
      type: ExtensionChartType
      x?: string
      y: string
      group?: string
    }
  }
}

export interface ExtensionRunnerContributions extends ExtensionDataContributions {
  operations?: ExtensionOperationDeclaration[]
  'analysis-kinds'?: ExtensionAnalysisKindDeclaration[]
}

export const EXTENSION_ID_RE = /^[a-z][a-z0-9-]{0,48}$/
export const EXTENSION_FIELD_NAME_RE = /^[a-z][a-z0-9_]{0,47}$/

export const MAX_EXTENSION_FIELDS = 500
export const MAX_EXTENSION_DECLARATIONS = 1000

export const EXTENSION_ENTRY_RE =
  /^([a-z_][a-z0-9_]*(?:\.[a-z_][a-z0-9_]*)*):([a-z_][a-z0-9_]*)$/

const declarationIdentity = z.object({
  id: z.string().regex(EXTENSION_ID_RE),
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(600).optional(),
})

const operationField = z.object({
  name: z.string().regex(EXTENSION_FIELD_NAME_RE),
  type: z.enum(EXTENSION_FIELD_TYPES),
  required: z.boolean(),
  description: z.string().trim().min(1).max(300).optional(),
  label: z.string().trim().min(1).max(80).optional(),
  unit: z.string().trim().min(1).max(24).optional(),
})

export type ExtensionJson = z.core.util.JSONType

const extensionValueSchema = z.unknown()
const extensionFieldsSchema = z.record(z.string(), z.unknown())

export type ExtensionValue = z.infer<typeof extensionValueSchema>

export type ExtensionFields = z.infer<typeof extensionFieldsSchema>

export function isRecord(value: ExtensionValue): value is ExtensionFields {
  return value instanceof Object && !Array.isArray(value)
}

export function text(
  value: ExtensionValue,
  min: number,
  max: number,
): value is string {
  return z
    .string()
    .refine((entry) => entry.trim().length >= min && entry.trim().length <= max)
    .safeParse(value).success
}

export function fieldList(
  where: string,
  label: string,

  value: ExtensionValue,
  errors: string[],
): ExtensionField[] | null {
  const parsedList = z
    .array(z.unknown())
    .max(MAX_EXTENSION_FIELDS)
    .safeParse(value)

  if (!parsedList.success) {
    errors.push(
      `${where} ${label} must be a list of at most ${MAX_EXTENSION_FIELDS}`,
    )

    return null
  }

  const seen = new Set<string>()
  const out: ExtensionField[] = []

  for (const entry of parsedList.data) {
    const named = operationField.pick({ name: true }).safeParse(entry)

    if (!named.success) {
      errors.push(`${where} ${label} names must match ^[a-z][a-z0-9_]{0,47}$`)

      return null
    }

    const parsed = operationField.safeParse(entry)

    if (!parsed.success) {
      const field = parsed.error.issues[0]?.path[0]
      const prefix = `${where} ${label} ${named.data.name}`

      const problem =
        field === 'required'
          ? 'must say whether it is required'
          : field === 'description'
            ? 'description must be 1-300 characters'
            : field === 'label'
              ? 'label must be 1-80 characters'
              : field === 'unit'
                ? 'unit must be 1-24 characters'
                : `has an unknown type (use ${EXTENSION_FIELD_TYPES.join(', ')})`

      errors.push(`${prefix} ${problem}`)

      return null
    }

    const field = parsed.data

    if (seen.has(field.name)) {
      errors.push(`${where} ${label} repeats ${field.name}`)

      return null
    }

    seen.add(field.name)

    const declaration: ExtensionField = {
      name: field.name,
      type: field.type,
      required: field.required,
    }

    if (field.description !== undefined)
      declaration.description = field.description

    if (field.label !== undefined) declaration.label = field.label

    if (field.unit !== undefined) declaration.unit = field.unit
    out.push(declaration)
  }

  return out
}

export function runner(
  where: string,

  value: ExtensionValue,
  errors: string[],
): ExtensionRunner | null {
  const kind = z.object({ kind: z.literal('python') }).safeParse(value)

  if (!kind.success) {
    errors.push(`${where} needs a python runner`)

    return null
  }

  const parsed = z
    .object({
      kind: z.literal('python'),
      entry: z.string().regex(EXTENSION_ENTRY_RE),
    })
    .safeParse(value)

  if (!parsed.success) {
    errors.push(
      `${where} runner entry must look like module:function, such as ops:viability`,
    )

    return null
  }

  return parsed.data
}

export function head(
  point: ExtensionRunnerPoint,

  entry: ExtensionFields,
  seen: Set<string>,
  errors: string[],
  descriptionRequired: boolean,
) {
  const where = `contributions.${point}`
  const id = declarationIdentity.pick({ id: true }).safeParse(entry)

  if (!id.success) {
    errors.push(`${where} entry ids must match ^[a-z][a-z0-9-]{0,48}$`)

    return null
  }

  if (seen.has(id.data.id)) {
    errors.push(`${where} has a duplicate id: ${id.data.id}`)

    return null
  }

  seen.add(id.data.id)
  const name = `${where}.${id.data.id}`
  const parsed = declarationIdentity.safeParse(entry)

  if (!parsed.success) {
    errors.push(
      parsed.error.issues[0]?.path[0] === 'title'
        ? `${name} title must be 1-120 characters`
        : `${name} description must be 1-600 characters`,
    )

    return null
  }

  if (descriptionRequired && parsed.data.description === undefined) {
    errors.push(`${name} description must be 1-600 characters`)

    return null
  }

  return { name, identity: parsed.data }
}

export function list(
  point: ExtensionRunnerPoint,

  value: ExtensionValue,
  errors: string[],
) {
  const parsed = z
    .array(z.unknown())
    .max(MAX_EXTENSION_DECLARATIONS)
    .safeParse(value)

  if (!parsed.success) {
    errors.push(
      `contributions.${point} must be a list of at most ${MAX_EXTENSION_DECLARATIONS}`,
    )

    return null
  }

  if (!parsed.data.every(isRecord)) {
    errors.push(`contributions.${point} entries must be objects`)

    return null
  }

  return parsed.data
}

const operationSetting = z.strictObject({
  name: z.string().regex(EXTENSION_FIELD_NAME_RE),
  label: z.string().trim().min(1).max(80),
  secret: z.boolean(),
  required: z.boolean(),
})

function operationSettings(
  where: string,

  value: ExtensionValue,
  errors: string[],
): ExtensionOperationSetting[] | null {
  if (value === undefined) return []

  if (!Array.isArray(value) || value.length > MAX_OPERATION_SETTINGS) {
    errors.push(
      `${where} settings must be a list of at most ${MAX_OPERATION_SETTINGS}`,
    )

    return null
  }

  const seen = new Set<string>()
  const out: ExtensionOperationSetting[] = []

  for (const candidate of value) {
    const parsed = operationSetting.safeParse(candidate)

    if (!parsed.success || seen.has(parsed.data.name)) {
      errors.push(
        `${where} settings need a unique name, a label of 1-80 characters, secret and required`,
      )

      return null
    }

    seen.add(parsed.data.name)
    out.push(parsed.data)
  }

  return out
}

export function parseOperations(
  value: ExtensionValue,
  errors: string[],
): ExtensionOperationDeclaration[] | null {
  const entries = list('operations', value, errors)

  if (!entries) return null
  const seen = new Set<string>()
  const out: ExtensionOperationDeclaration[] = []

  for (const entry of entries) {
    const metadata = head('operations', entry, seen, errors, true)

    if (!metadata) return null
    const { name, identity } = metadata

    if (entry.access !== 'read' && entry.access !== 'write') {
      errors.push(`${name} access must be read or write`)

      return null
    }

    const inputs = fieldList(name, 'inputs', entry.inputs, errors)
    const outputs = fieldList(name, 'outputs', entry.outputs, errors)
    const run = runner(name, entry.runner, errors)

    const settings = operationSettings(name, entry.settings, errors)

    if (!inputs || !outputs || !run || !settings) return null

    const operation: ExtensionOperationDeclaration = {
      id: identity.id,
      title: identity.title,
      description: identity.description ?? '',
      access: entry.access,
      inputs,
      outputs,
      runner: run,
    }

    if (settings.length > 0) operation.settings = settings
    out.push(operation)
  }

  if (!sharedSettingsAgree(out, errors)) return null

  return out
}

function sharedSettingsAgree(
  operations: readonly ExtensionOperationDeclaration[],
  errors: string[],
): boolean {
  const seen = new Map<string, ExtensionOperationSetting>()

  for (const operation of operations) {
    for (const setting of operation.settings ?? []) {
      const first = seen.get(setting.name)

      if (!first) {
        seen.set(setting.name, setting)
        continue
      }

      if (
        first.label !== setting.label ||
        first.secret !== setting.secret ||
        first.required !== setting.required
      ) {
        errors.push(
          `operations share the setting ${setting.name}, so every operation that declares it needs the same label, secret and required`,
        )

        return false
      }
    }
  }

  return true
}

export function parseAnalysisKinds(
  value: ExtensionValue,
  errors: string[],
): ExtensionAnalysisKindDeclaration[] | null {
  const entries = list('analysis-kinds', value, errors)

  if (!entries) return null
  const seen = new Set<string>()
  const out: ExtensionAnalysisKindDeclaration[] = []

  for (const entry of entries) {
    const metadata = head('analysis-kinds', entry, seen, errors, false)

    if (!metadata) return null
    const { name, identity } = metadata

    const inputList = z
      .array(z.unknown())
      .min(1)
      .max(MAX_EXTENSION_FIELDS)
      .safeParse(entry.inputs)

    if (!inputList.success) {
      errors.push(`${name} needs 1-${MAX_EXTENSION_FIELDS} inputs`)

      return null
    }

    const inputs: ExtensionAnalysisKindDeclaration['inputs'] = []
    const inputNames = new Set<string>()

    for (const raw of inputList.data) {
      const input = z
        .object({
          name: z.string().regex(EXTENSION_FIELD_NAME_RE),
          label: z.string().trim().min(1).max(80),
          type: z.enum(['number', 'category']),
          required: z.boolean(),
        })
        .safeParse(raw)

      if (!input.success || inputNames.has(input.data.name)) {
        errors.push(
          `${name} inputs need a unique name, a label, a type of number or category, and required`,
        )

        return null
      }

      inputNames.add(input.data.name)
      inputs.push(input.data)
    }

    const run = runner(name, entry.runner, errors)

    if (!run) return null

    const result = z
      .object({
        columns: z.array(z.unknown()).min(1).max(MAX_EXTENSION_FIELDS),
        chart: z.unknown().optional(),
      })
      .safeParse(entry.result)

    if (!result.success) {
      errors.push(`${name} result needs 1-${MAX_EXTENSION_FIELDS} columns`)

      return null
    }

    const columns: ExtensionAnalysisColumn[] = []
    const columnNames = new Set<string>()

    for (const raw of result.data.columns) {
      const column = z
        .object({
          name: z.string().regex(EXTENSION_FIELD_NAME_RE),
          type: z.enum(['number', 'text']),
        })
        .safeParse(raw)

      if (!column.success || columnNames.has(column.data.name)) {
        errors.push(
          `${name} result columns need a unique name and a type of number or text`,
        )

        return null
      }

      columnNames.add(column.data.name)
      columns.push(column.data)
    }

    let chart: ExtensionAnalysisKindDeclaration['result']['chart']

    if (result.data.chart !== undefined) {
      const numeric = new Set(
        columns.flatMap((column) =>
          column.type === 'number' ? [column.name] : [],
        ),
      )

      const parsed = z
        .object({
          type: z.enum(EXTENSION_CHART_TYPES),
          x: z
            .string()
            .refine((column) => columnNames.has(column))
            .optional(),
          y: z.string().refine((column) => numeric.has(column)),
          group: z
            .string()
            .refine((column) => columnNames.has(column))
            .optional(),
        })
        .safeParse(result.data.chart)

      const xMissing =
        parsed.success &&
        parsed.data.x === undefined &&
        !EXTENSION_CHART_TYPES_WITHOUT_X.includes(parsed.data.type)

      if (!parsed.success || xMissing) {
        errors.push(
          `${name} chart needs a type (line, scatter, bar, box, histogram or heatmap), an x column (box and histogram can leave it out), a numeric y column and an optional group column, all from the result columns`,
        )

        return null
      }

      const c = parsed.data
      chart = { type: c.type, y: c.y }

      if (c.x !== undefined) chart.x = c.x

      if (c.group !== undefined) chart.group = c.group
    }

    const declaration: ExtensionAnalysisKindDeclaration = {
      id: identity.id,
      title: identity.title,
      inputs,
      runner: run,
      result: { columns },
    }

    if (identity.description !== undefined)
      declaration.description = identity.description

    if (chart) declaration.result.chart = chart
    out.push(declaration)
  }

  return out
}

export function pluginOperationName(
  pluginKey: string,
  operationId: string,
): `plugin.${string}.${string}` {
  return `plugin.${pluginKey}.${operationId}`
}

const PLUGIN_NAME_RE =
  /^plugin\.([a-z][a-z0-9-]{0,48})\.([a-z][a-z0-9-]{0,48})$/

export function parsePluginName(
  name: string,
): { key: string; id: string } | null {
  const match = PLUGIN_NAME_RE.exec(name)

  return match ? { key: match[1], id: match[2] } : null
}

const JSON_SCHEMA_TYPE = {
  text: { type: 'string' },
  number: { type: 'number' },
  integer: { type: 'integer' },
  boolean: { type: 'boolean' },
  date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
  json: {},
} satisfies Record<
  ExtensionFieldType,
  Pick<z.core.JSONSchema.JSONSchema, 'type' | 'pattern'>
>

export function fieldsJsonSchema(fields: readonly ExtensionField[]) {
  const properties = new Map<
    string,
    Pick<z.core.JSONSchema.JSONSchema, 'type' | 'pattern' | 'description'>
  >()

  for (const field of fields) {
    const property: Pick<
      z.core.JSONSchema.JSONSchema,
      'type' | 'pattern' | 'description'
    > = { ...JSON_SCHEMA_TYPE[field.type] }

    if (field.description) property.description = field.description
    properties.set(field.name, property)
  }

  return {
    type: 'object',
    properties: Object.fromEntries(properties),
    required: fields.flatMap((field) => (field.required ? [field.name] : [])),
    additionalProperties: false,
  }
}
