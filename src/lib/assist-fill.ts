import { z } from 'zod'

import { PAGE_AI_MAX_TEXT_CHARS } from './page-ai'

export interface FillField {
  key: string
  label: string

  hint?: string
}

export const FILL_PDF_MAX_BYTES = 6 * 1024 * 1024

export const FILL_INSTRUCTION =
  'Read the source and give a value for each listed field that the source states. Reply with one JSON object only, whose keys are the field keys and whose values are strings. Leave out any field the source does not state. Never guess or invent a value.'

export interface FillValues {
  [fieldKey: string]: string
}

const fillAnswerSchema = z.record(z.string(), z.unknown())

const fillScalarSchema = z.union([z.string(), z.number()])

export function buildFillText(
  fields: readonly FillField[],
  source: string,
): string {
  const list = fields
    .map(
      (field) =>
        `- ${field.key}: ${field.label}${field.hint ? ` (${field.hint})` : ''}`,
    )
    .join('\n')

  const head = `Fields:\n${list}\n\nSource:\n`
  const room = Math.max(0, PAGE_AI_MAX_TEXT_CHARS - head.length)

  return head + source.trim().slice(0, room)
}

export function parseFillResponse(
  answer: string,
  fields: readonly FillField[],
): FillValues {
  const start = answer.indexOf('{')
  const end = answer.lastIndexOf('}')

  if (start === -1 || end <= start) return {}
  let decoded: unknown

  try {
    decoded = JSON.parse(answer.slice(start, end + 1))
  } catch {
    return {}
  }

  const parsed = fillAnswerSchema.safeParse(decoded)

  if (!parsed.success) return {}
  const known = new Set(fields.map((field) => field.key))
  const values: FillValues = {}

  for (const [key, raw] of Object.entries(parsed.data)) {
    if (!known.has(key)) continue

    const scalar = fillScalarSchema.safeParse(raw)

    if (!scalar.success) continue
    const value = String(scalar.data).trim()

    if (value === '' || value.length > 500) continue
    values[key] = value
  }

  return values
}

export function onlyIsoDate(value: string): string | null {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null
}
