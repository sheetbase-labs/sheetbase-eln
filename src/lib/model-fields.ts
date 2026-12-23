import type { DataClient } from '#/lib/data-client'
import { personName, wellFromText } from './well-person'
import { z } from 'zod'
import { toJsonObject } from '#/lib/json'
import { formatNumber } from '#/lib/format-numbers'
import {
  pipelineJsonObjectSchema,
  pipelineJsonValueSchema,
} from './pipelines/types'
import { listByIds } from '#/lib/chunk-ids'
import { fieldDefinitionFromModelField } from '#/lib/field-definition'
import {
  displayTimeOrDuration,
  timeOrDurationFromText,
} from '#/lib/time-duration'
import type {
  FieldCardinality,
  FieldDefinition,
  FieldLogicalType,
  FieldOption,
  PersistedModelFieldCategorySource,
  FieldQuantityDefinition,
  FieldRelationship,
} from '#/lib/field-definition'
import {
  displayQuantity,
  fieldDisplayUnit,
  parseQuantityNumericValue,
  validateFieldValue,
} from '#/lib/field-value-validation'

export type ModelFieldLogicalType = FieldLogicalType

export type ModelFieldOption = FieldOption

export type ModelMetadataPatch<Metadata> = Partial<{
  [
    Key in keyof Metadata as string extends Key
      ? never
      : number extends Key
        ? never
        : Key
  ]: Metadata[Key]
}>

export function modelMetadataSchema<
  Definitions extends Record<string, z.ZodType>,
>(definitions: Definitions) {
  const known = z.object(definitions)

  return pipelineJsonObjectSchema.transform(
    (
      value,
      context,
    ): z.output<typeof known> & z.infer<typeof pipelineJsonObjectSchema> => {
      const parsed = known.safeParse(value)

      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          context.addIssue({
            code: 'custom',
            path: issue.path,
            message: issue.message,
          })
        }

        return z.NEVER
      }

      return { ...value, ...parsed.data }
    },
  )
}

export const modelFieldValidationSchema = modelMetadataSchema({
  min: z.number().optional(),
  max: z.number().optional(),
  minLength: z.number().optional(),
  maxLength: z.number().optional(),
  pattern: z.string().optional(),
  regex: z.string().optional(),
  targetModelKey: z.string().optional(),
})

export const modelFieldUnitSchema = modelMetadataSchema({
  symbol: z.string().optional(),
  unit: z.string().optional(),
})

export type ModelFieldValidation = z.infer<typeof modelFieldValidationSchema>

export type ModelFieldUnit = z.infer<typeof modelFieldUnitSchema>

export interface ModelFieldDefinition {
  id: string
  modelKey: string
  fieldName: string
  label: string
  description: string | null
  displayOrder: number

  section?: string | null

  showInList?: boolean

  showInHeader?: boolean

  askOnCreate?: boolean
  logicalType: ModelFieldLogicalType
  nullable: boolean
  defaultValue: z.core.util.JSONType | undefined
  unit: ModelFieldUnit | null
  quantity?: FieldQuantityDefinition | null
  validation: ModelFieldValidation
  cardinality?: FieldCardinality
  categorySource?: PersistedModelFieldCategorySource | null
  relationship?: FieldRelationship | null
  lifecycle: 'draft' | 'backfilling' | 'active' | 'retired'
  options: ModelFieldOption[]

  createdAt?: string | null

  definition?: FieldDefinition
}

export interface ModelKind {
  key: string
  label: string
  identityTable: string
}

export interface ModelFieldRecordValues {
  customFields: { [field: string]: z.core.util.JSONType }
  metadataVersion: number
  locked: boolean
}

interface DefinitionWire {
  id: string
  kind: string
  field_name: string
  label: string
  description: string | null
  display_order: number
  section?: string | null
  show_in_list?: boolean
  show_in_header?: boolean
  ask_on_create?: boolean
  logical_type: ModelFieldLogicalType
  nullable: boolean
  default_value: z.core.util.JSONType | undefined
  unit: ModelFieldUnit | null
  quantity: FieldQuantityDefinition | null
  validation: ModelFieldValidation
  cardinality: FieldCardinality
  category_source: PersistedModelFieldCategorySource | null
  relationship: FieldRelationship | null
  lifecycle: ModelFieldDefinition['lifecycle']
  created_at: string | null
}

interface OptionWire {
  id: string
  definition_id: string
  key: string
  label: string
  display_order: number
  lifecycle: ModelFieldOption['lifecycle']
}

export async function fetchModelFields(
  client: DataClient,
  modelKey: string,
  includeRetired = false,
  versionId?: string,
): Promise<ModelFieldDefinition[]> {
  if (!versionId) {
    const model = (
      await client.list<{ id: string }>(
        'record_models',
        `?key=eq.${encodeURIComponent(modelKey)}&select=id`,
      )
    ).at(0)

    if (model?.id) {
      const published = (
        await client.list<{ id: string }>(
          'record_model_versions',
          `?model_id=eq.${model.id}&lifecycle=eq.published&order=version.desc&limit=1&select=id`,
        )
      ).at(0)

      if (!published?.id) return []

      return fetchModelFields(client, modelKey, includeRetired, published.id)
    }
  }

  if (versionId) {
    const version = (
      await client.list<{
        definition: {
          fields: (DefinitionWire & { options?: ModelFieldOption[] })[]
        }
      }>(
        'record_model_versions',
        `?id=eq.${encodeURIComponent(versionId)}&select=definition`,
      )
    ).at(0)

    if (!version) throw new Error('The record’s Model version is unavailable.')

    const visible = version.definition.fields.filter(
      (field) => includeRetired || field.lifecycle === 'active',
    )

    const liveTerms = await fetchLiveTermOptions(client, visible)

    return visible
      .map((field) => {
        const modelField: ModelFieldDefinition = {
          id: field.id,
          modelKey,
          fieldName: field.field_name,
          label: field.label,
          description: field.description ?? null,
          displayOrder: field.display_order,
          section: field.section ?? null,
          showInHeader: field.show_in_header ?? false,
          logicalType: field.logical_type,
          nullable: field.nullable,
          defaultValue: pipelineJsonValueSchema
            .optional()
            .parse(field.default_value),
          unit: modelFieldUnitSchema.nullable().parse(field.unit ?? null),
          quantity: field.quantity ?? null,
          validation: modelFieldValidationSchema.parse(field.validation),
          cardinality: field.cardinality,
          categorySource: field.category_source,
          relationship: field.relationship,
          lifecycle: field.lifecycle,
          options: liveTermOptionsFor(liveTerms, field) ?? field.options ?? [],
        }

        return {
          ...modelField,
          definition: fieldDefinitionFromModelField(modelField),
        }
      })
      .sort((a, b) => a.displayOrder - b.displayOrder)
  }

  const lifecycle = includeRetired ? 'in.(active,retired)' : 'eq.active'

  const definitions = await client.list<DefinitionWire>(
    'record_field_definitions',
    `?kind=eq.${modelKey}&lifecycle=${lifecycle}&order=display_order.asc,field_name.asc`,
  )

  if (definitions.length === 0) return []

  const options = await listByIds(
    definitions.map(({ id }) => id),
    (ids) =>
      client.list<OptionWire>(
        'model_field_options',
        `?definition_id=in.(${ids})&order=display_order.asc,key.asc`,
      ),
  )

  const optionsByDefinition = new Map<string, OptionWire[]>()

  for (const option of options) {
    optionsByDefinition.set(option.definition_id, [
      ...(optionsByDefinition.get(option.definition_id) ?? []),
      option,
    ])
  }

  return definitions.map((definition) => {
    const modelField = {
      id: definition.id,
      modelKey: definition.kind,
      fieldName: definition.field_name,
      label: definition.label,
      description: definition.description,
      displayOrder: definition.display_order,
      section: definition.section ?? null,
      showInList: definition.show_in_list ?? false,
      askOnCreate: definition.ask_on_create ?? true,
      logicalType: definition.logical_type,
      nullable: definition.nullable,
      defaultValue: pipelineJsonValueSchema
        .optional()
        .parse(definition.default_value),
      unit: modelFieldUnitSchema.nullable().parse(definition.unit),
      quantity: definition.quantity,
      validation: modelFieldValidationSchema.parse(definition.validation),
      cardinality: definition.cardinality,
      categorySource: definition.category_source,
      relationship: definition.relationship,
      lifecycle: definition.lifecycle,
      createdAt: definition.created_at,
      options: (optionsByDefinition.get(definition.id) ?? []).map((option) => ({
        id: option.id,
        key: option.key,
        label: option.label,
        displayOrder: option.display_order,
        lifecycle: option.lifecycle,
      })),
    }

    return {
      ...modelField,
      definition: fieldDefinitionFromModelField(modelField),
    }
  })
}

interface TermWire {
  id: string
  term_list_id: string
  key: string
  label: string
  display_order: number
  lifecycle: 'active' | 'retired'
}

function vocabularyListId(field: DefinitionWire): string | null {
  const source = field.category_source

  return source?.kind === 'vocabulary' ? source.vocabularyId : null
}

// A version's JSON keeps the options a field had when it was published. A
// field that uses a shared list always shows the list's current terms.
async function fetchLiveTermOptions(
  client: DataClient,
  fields: DefinitionWire[],
): Promise<Map<string, ModelFieldOption[]>> {
  const listIds = [
    ...new Set(
      fields.flatMap((field) => {
        const id = vocabularyListId(field)

        return id ? [id] : []
      }),
    ),
  ]

  const byList = new Map<string, ModelFieldOption[]>()

  if (listIds.length === 0) return byList

  const terms = await listByIds(listIds, (ids) =>
    client.list<TermWire>(
      'term_list_terms',
      `?term_list_id=in.(${ids})&order=display_order.asc,key.asc`,
    ),
  )

  for (const term of terms) {
    byList.set(term.term_list_id, [
      ...(byList.get(term.term_list_id) ?? []),
      {
        id: term.id,
        key: term.key,
        label: term.label,
        displayOrder: term.display_order,
        lifecycle: term.lifecycle,
      },
    ])
  }

  return byList
}

function liveTermOptionsFor(
  terms: Map<string, ModelFieldOption[]>,
  field: DefinitionWire,
): ModelFieldOption[] | null {
  const id = vocabularyListId(field)

  return id ? (terms.get(id) ?? []) : null
}

export function fetchModelKinds(client: DataClient): Promise<ModelKind[]> {
  return client
    .list<{ key: string; label: string; identity_table: string }>(
      'model_kinds',
      '?order=label.asc',
    )
    .then((rows) =>
      rows.map((row) => ({
        key: row.key,
        label: row.label,
        identityTable: row.identity_table,
      })),
    )
}

export async function fetchRecordModelFieldValues(
  client: DataClient,
  recordId: string,
): Promise<ModelFieldRecordValues> {
  const rows = await client.list<{
    custom_fields: ModelFieldRecordValues['customFields']
    metadata_version: number
    locked_at: string | null
  }>(
    'records',
    `?id=eq.${encodeURIComponent(recordId)}&select=custom_fields,metadata_version,locked_at`,
  )

  const row = rows.at(0)

  if (!row) throw new Error('Record not found.')

  return {
    customFields: pipelineJsonObjectSchema.parse(row.custom_fields),
    metadataVersion: row.metadata_version,
    locked: row.locked_at !== null,
  }
}

export function updateRecordModelFieldValues(
  client: DataClient,
  recordId: string,
  expectedMetadataVersion: number,
  values: ModelFieldRecordValues['customFields'],
) {
  return client.rpc('update_record_custom_fields', {
    p_record_id: recordId,
    p_expected_metadata_version: expectedMetadataVersion,
    p_values: values,
  })
}

export async function fetchModelFieldsWithUsage(
  client: DataClient,
  modelKey: string,
): Promise<Array<ModelFieldDefinition & { usageCount: number }>> {
  const fields = await fetchModelFields(client, modelKey, true)

  return Promise.all(
    fields.map(async (field) => ({
      ...field,
      usageCount: Number(
        await client.rpc<number>('model_field_usage', {
          p_definition_id: field.id,
        }),
      ),
    })),
  )
}

export function modelFieldColumnId(fieldName: string): string {
  return `custom:${fieldName}`
}

export function definitionOfModelField(
  definition: ModelFieldDefinition,
): FieldDefinition {
  return definition.definition ?? fieldDefinitionFromModelField(definition)
}

export function parseModelFieldInput(
  definition: ModelFieldDefinition,
  value: string | boolean,
) {
  const boolean = z.boolean().safeParse(value)

  if (boolean.success) return boolean.data

  const text = z.string().safeParse(value)

  if (!text.success) return value

  if (text.data === '') return definition.nullable ? null : text.data

  if (
    definition.logicalType === 'integer' ||
    definition.logicalType === 'decimal'
  ) {
    const parsed = parseQuantityNumericValue(
      definitionOfModelField(definition),
      text.data,
    )

    const numeric = z.number().safeParse(parsed)

    if (numeric.success) return numeric.data

    return text.data
  }

  if (
    definition.logicalType === 'time' ||
    definition.logicalType === 'duration'
  )
    return timeOrDurationFromText(definition.logicalType, text.data)

  if (definition.logicalType === 'well') return wellFromText(text.data)

  return text.data
}

export function validateModelFieldValue<Value>(
  definition: ModelFieldDefinition,

  value: Value,
): string | null {
  return validateFieldValue(definitionOfModelField(definition), value)
}

export function modelFieldValuesFromInput(
  definitions: ModelFieldDefinition[],
  values: Record<string, string | boolean>,
  omitBlank: boolean,
) {
  return Object.fromEntries(
    definitions.flatMap(
      (definition): [string, ReturnType<typeof parseModelFieldInput>][] => {
        const hasValue = Object.prototype.hasOwnProperty.call(
          values,
          definition.fieldName,
        )

        if (omitBlank && !hasValue) {
          return definition.logicalType === 'boolean' &&
            !definition.nullable &&
            definition.defaultValue === null
            ? [[definition.fieldName, false]]
            : []
        }

        const value =
          values[definition.fieldName] ??
          (definition.logicalType === 'boolean' ? false : '')

        if (omitBlank && value === '') return []

        return [[definition.fieldName, parseModelFieldInput(definition, value)]]
      },
    ),
  )
}

export function displayModelFieldValue<Value>(
  definition: ModelFieldDefinition,

  value: Value,

  people?: ReadonlyMap<string, string>,

  /** Digits exactly as stored (for files), not "4.6 × 10¹²". */
  options: { exact?: boolean } = {},
): string {
  if (value === null || value === undefined || value === '') return '—'
  const number = z.number().safeParse(value)

  const numeral = (n: number) => (options.exact ? String(n) : formatNumber(n))

  if (definition.logicalType === 'person')
    return personName(modelFieldValueText(value), people)

  if (definition.logicalType === 'boolean') return value === true ? 'Yes' : 'No'

  if (
    definition.logicalType === 'time' ||
    definition.logicalType === 'duration'
  )
    return displayTimeOrDuration(definition.logicalType, value)

  if (definition.logicalType === 'category') {
    return (
      definition.options.find(
        (option) => option.key === value || option.id === value,
      )?.label ?? modelFieldValueText(value)
    )
  }

  const legacySymbol = definition.unit?.symbol ?? null

  const unit = fieldDisplayUnit(
    definitionOfModelField(definition),
    legacySymbol,
  )

  if (number.success && definitionOfModelField(definition).quantity) {
    const shown = displayQuantity(
      definitionOfModelField(definition),
      number.data,
    )

    return shown.unit
      ? `${numeral(shown.value)} ${shown.unit}`
      : numeral(shown.value)
  }

  const text = number.success
    ? numeral(number.data)
    : modelFieldValueText(value)

  return unit ? `${text} ${unit}` : text
}

export function modelFieldValueText<Value>(value: Value): string {
  const parsed = pipelineJsonValueSchema.safeParse(value)

  if (!parsed.success) return '—'

  const scalar = z
    .union([z.string(), z.number(), z.boolean(), z.null()])
    .safeParse(parsed.data)

  return scalar.success ? String(scalar.data) : JSON.stringify(parsed.data)
}

export interface ModelFieldSemanticsInput {
  quantity: FieldQuantityDefinition | null
  cardinality: FieldCardinality
  categorySource: PersistedModelFieldCategorySource | null
  relationship: FieldRelationship | null
}

export function configureModelFieldSemantics(
  client: DataClient,
  definitionId: string,
  semantics: ModelFieldSemanticsInput,
) {
  return client.rpc(
    'configure_model_field_semantics',
    toJsonObject({
      p_definition_id: definitionId,
      p_quantity: semantics.quantity,
      p_cardinality: semantics.cardinality,
      p_category_source: semantics.categorySource,
      p_relationship: semantics.relationship,
    }),
  )
}

export function modelFieldValidationForServer(
  validation: ModelFieldValidation,
) {
  const { pattern, ...rest } = validation

  if (pattern) {
    return { ...rest, regex: pattern }
  }

  return validation
}

export interface CreateModelFieldWithSemanticsInput {
  workspaceId: string
  modelKey: string
  fieldName: string
  label: string
  logicalType: ModelFieldLogicalType
  nullable: boolean
  defaultValue: ModelFieldDefinition['defaultValue']
  validation: ModelFieldValidation
  unit: ModelFieldUnit | null
  description: string | null
  options: Array<{ key: string; label: string }>
  semantics: ModelFieldSemanticsInput
}

export async function createModelFieldWithSemantics(
  client: DataClient,
  input: CreateModelFieldWithSemanticsInput,
) {
  const created = await client.rpc<{ id: string }>(
    'create_model_field',
    toJsonObject({
      p_workspace_id: input.workspaceId,
      p_model_key: input.modelKey,
      p_field_name: input.fieldName,
      p_label: input.label,
      p_logical_type: input.logicalType,
      p_nullable: input.nullable,
      p_default_value: input.defaultValue ?? null,
      p_validation: modelFieldValidationForServer(input.validation),
      p_unit: input.unit,
      p_description: input.description,
    }),
  )

  await configureModelFieldSemantics(client, created.id, input.semantics)
  let position = 0

  for (const option of input.options) {
    position += 1
    await client.rpc('create_model_field_option', {
      p_definition_id: created.id,
      p_key: option.key,
      p_label: option.label,
      p_display_order: position,
    })
  }

  return client.rpc('activate_model_field', {
    p_definition_id: created.id,
  })
}
