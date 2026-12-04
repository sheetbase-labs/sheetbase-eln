import { operatorsForField } from '@sheetbase-labs/sheetbase-shared'
import type {
  ConditionNode,
  FilterOperator,
  GroupNode,
  SheetbaseField,
} from '@sheetbase-labs/sheetbase-shared'
import { z } from 'zod'

import { extractJsonObject } from './ai-import-mapping'

export const AI_SEARCH_MAX_FIELDS = 150
const MAX_CONDITIONS = 12

type ProposedValue =
  | string
  | number
  | boolean
  | null
  | ProposedValue[]
  | { [key: string]: ProposedValue }

const proposedValueSchema: z.ZodType<ProposedValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(proposedValueSchema),
    z.record(z.string(), proposedValueSchema),
  ]),
)

type FilterValue = string | number | boolean

const answerSchema = z.object({
  text: z.string().nullish(),
  match: z.enum(['all', 'any']).nullish(),
  filters: z
    .array(
      z.object({
        field: z.string(),
        operator: z.string(),
        value: proposedValueSchema.optional(),
      }),
    )
    .default([]),
})

function describeField(field: SheetbaseField): string {
  const ops = operatorsForField(field).join(',')

  const options =
    field.options && field.options.length > 0 && field.options.length <= 12
      ? ` | choices: ${field.options.join(', ')}`
      : ''

  return `- ${field.id} | ${field.label} | ${field.dataType} | operators: ${ops}${options}`
}

export function searchInstruction(
  question: string,
  fields: readonly SheetbaseField[],
  today: string,
): string {
  return [
    `Today is ${today}.`,
    `Search question: ${JSON.stringify(question.trim())}`,
    'Fields you may filter on (id | label | type | operators):',
    ...fields.slice(0, AI_SEARCH_MAX_FIELDS).map(describeField),
    '',
    'Reply with JSON only: {"text":"<words to search for, or empty>","match":"all|any","filters":[{"field":"<field id>","operator":"<operator>","value":<value>}]}.',
    'Values: text for text and choice fields (use the label a person would type, e.g. a project name), a number for number fields, true or false for yes/no fields, an ISO date (YYYY-MM-DD) for dates, [from,to] for between, a list for in, a number of days for withinLastDays. Leave value out for isNull and notNull.',
    'Put words that are not a filter (what the person is looking for) in "text". Use "any" only when the question says "or".',
  ].join('\n')
}

export interface AiSearchProposal {
  q: string

  filter: GroupNode | null

  skipped: string[]
}

let counter = 0

function nodeId(): string {
  counter += 1

  return `ai_${counter}`
}

const booleanWordSchema = z
  .enum(['true', 'false'])
  .transform((word) => word === 'true')

const booleanSchema = z.union([z.boolean(), booleanWordSchema])

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}/)

const textSchema = z.union([z.string(), z.number()])

function coerceScalar(
  field: SheetbaseField,
  value: ProposedValue | undefined,
): FilterValue | undefined {
  if (field.dataType === 'number') {
    const parsed = z.coerce.number().safeParse(value)

    return parsed.success && Number.isFinite(parsed.data)
      ? parsed.data
      : undefined
  }

  if (field.dataType === 'boolean') {
    const parsed = booleanSchema.safeParse(value)

    return parsed.success ? parsed.data : undefined
  }

  if (field.dataType === 'date' || field.dataType === 'datetime') {
    const parsed = dateSchema.safeParse(value)

    return parsed.success ? parsed.data : undefined
  }

  const parsed = textSchema.safeParse(value)

  return parsed.success ? String(parsed.data) : undefined
}

async function resolveOption(
  field: SheetbaseField,
  value: ProposedValue | undefined,
): Promise<string | undefined> {
  const parsed = z.string().safeParse(value)

  if (!parsed.success) return undefined
  const wanted = parsed.data

  if (field.options && field.options.length > 0) {
    const wantedOption = wanted.trim().toLowerCase()

    return field.options.find((option) => option.toLowerCase() === wantedOption)
  }

  if (!field.loadOptions) return wanted
  const options = await field.loadOptions(wanted).catch(() => [])
  const wantedLabel = wanted.trim().toLowerCase()

  const exact =
    options.find((option) => option.value === wanted) ??
    options.find((option) => option.label.toLowerCase() === wantedLabel)

  if (exact) return exact.value

  return options.length === 1 ? options[0].value : undefined
}

async function buildCondition(
  field: SheetbaseField,
  operator: FilterOperator,
  raw: ProposedValue | undefined,
): Promise<ConditionNode | null> {
  const base = { type: 'condition' as const, id: nodeId(), field: field.id }

  if (operator === 'isNull' || operator === 'notNull')
    return { ...base, operator }

  const hasChoices = Boolean(
    (field.options && field.options.length > 0) || field.loadOptions,
  )

  const one = async (value: ProposedValue | undefined) =>
    hasChoices ? await resolveOption(field, value) : coerceScalar(field, value)

  if (operator === 'withinLastDays') {
    const days = Number(raw)

    return Number.isFinite(days) && days > 0
      ? { ...base, operator, value: Math.round(days) }
      : null
  }

  if (operator === 'between') {
    if (!Array.isArray(raw) || raw.length !== 2) return null
    const pair = [coerceScalar(field, raw[0]), coerceScalar(field, raw[1])]

    return pair.every((v) => v !== undefined)
      ? { ...base, operator, value: pair }
      : null
  }

  if (operator === 'in') {
    const list = Array.isArray(raw) ? raw : [raw]

    const values = (await Promise.all(list.map(one))).filter(
      (v) => v !== undefined,
    )

    return values.length === list.length && values.length > 0
      ? { ...base, operator, value: values }
      : null
  }

  const value = await one(raw)

  return value === undefined ? null : { ...base, operator, value }
}

export async function parseSearchAnswer(
  text: string,
  fields: readonly SheetbaseField[],
): Promise<AiSearchProposal | null> {
  const parsed = answerSchema.safeParse(extractJsonObject(text))

  if (!parsed.success) return null
  const byId = new Map(fields.map((field) => [field.id, field]))

  const attempts = await Promise.all(
    parsed.data.filters.slice(0, MAX_CONDITIONS).map(async (filter) => {
      const field = byId.get(filter.field)

      const label = `${field?.label ?? filter.field} ${filter.operator} ${
        filter.value === undefined ? '' : JSON.stringify(filter.value)
      }`.trim()

      if (!field) return { label, condition: null }

      const operator = operatorsForField(field).find(
        (candidate) => candidate === filter.operator,
      )

      if (!operator) return { label, condition: null }

      return {
        label,
        condition: await buildCondition(field, operator, filter.value),
      }
    }),
  )

  const conditions: ConditionNode[] = []
  const skipped: string[] = []

  for (const attempt of attempts) {
    if (attempt.condition) conditions.push(attempt.condition)
    else skipped.push(attempt.label)
  }

  const match = parsed.data.match === 'any' ? 'OR' : 'AND'

  return {
    q: (parsed.data.text ?? '').trim(),
    filter:
      conditions.length > 0
        ? {
            type: 'group',
            id: nodeId(),
            combinator: match,
            children: conditions,
          }
        : null,
    skipped,
  }
}
