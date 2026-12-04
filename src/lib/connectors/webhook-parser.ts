import { z } from 'zod'

import { pipelineJsonObjectSchema } from '#/lib/pipelines/types'
import type { ResolvedParser } from './parser-resolution'
import type { ParsedInstrumentPayload } from './registry'

export const WEBHOOK_PARSER_MAX_ROWS = 200_000
export const WEBHOOK_PARSER_MAX_COLUMNS = 500
export const WEBHOOK_PARSER_RESPONSE_BYTES = 50 * 1024 * 1024

export class WebhookParserError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'WebhookParserError'
    this.code = code
  }
}

const cell = z.union([z.string(), z.number(), z.boolean(), z.null()])

const cellsSchema = z.custom<Record<string, z.infer<typeof cell>>>((value) => {
  const parsed = pipelineJsonObjectSchema.safeParse(value)

  return (
    parsed.success &&
    Object.values(parsed.data).every((entry) => cell.safeParse(entry).success)
  )
})

const responseSchema = z.object({
  headers: z
    .array(z.string().min(1))
    .max(WEBHOOK_PARSER_MAX_COLUMNS)
    .optional(),
  rows: z.array(cellsSchema).max(WEBHOOK_PARSER_MAX_ROWS),
  metadata: cellsSchema.optional(),
  warnings: z.array(z.string()).max(100).optional(),
})

function asText(value: string | number | boolean | null): string {
  if (value === null) return ''

  return String(value)
}

export function readWebhookParserAnswer(
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- External HTTP JSON is immediately validated by responseSchema before any rows are accessed.
  body: unknown,
): ParsedInstrumentPayload {
  const parsed = responseSchema.safeParse(body)

  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    throw new WebhookParserError(
      'webhook_bad_answer',
      `The parser’s answer isn’t in the expected shape (${issue.path.join('.') || 'body'}: ${issue.message}).`,
    )
  }

  const { rows, metadata, warnings } = parsed.data
  const headers = parsed.data.headers ?? []
  const known = new Set(headers)

  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (!known.has(key)) {
        if (parsed.data.headers) {
          throw new WebhookParserError(
            'webhook_bad_answer',
            `A row has a column “${key}” that isn’t in the answer’s headers.`,
          )
        }

        known.add(key)
        headers.push(key)
      }
    }
  }

  if (headers.length > WEBHOOK_PARSER_MAX_COLUMNS) {
    throw new WebhookParserError(
      'webhook_bad_answer',
      `The answer has more than ${WEBHOOK_PARSER_MAX_COLUMNS} columns.`,
    )
  }

  return {
    headers,
    rows: rows.map((row) =>
      Object.fromEntries(headers.map((h) => [h, asText(row[h] ?? null)])),
    ),
    metadata: Object.fromEntries(
      Object.entries(metadata ?? {}).map(([k, v]) => [k, asText(v)]),
    ),
    warnings: warnings ?? [],
  }
}

const refusalSchema = z.object({
  error: z.object({ message: z.string().trim().min(1) }),
})

export function readWebhookParserError(
  status: number,
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- External HTTP error JSON is immediately validated by refusalSchema before its message is used.
  body: unknown,
): WebhookParserError {
  const refusal = refusalSchema.safeParse(body)

  if (refusal.success) {
    return new WebhookParserError(
      'webhook_refused',
      refusal.data.error.message.slice(0, 500),
    )
  }

  return new WebhookParserError(
    'webhook_error',
    `The parser service answered with status ${status}.`,
  )
}

const targetSchema = z.object({ webhook: z.object({ url: z.string().min(1) }) })

export function webhookTarget(
  signature: ResolvedParser['signature'],
): { url: string } | null {
  const target = targetSchema.safeParse(signature)

  return target.success ? target.data.webhook : null
}

export function webhookMediaType(fileName: string): string {
  if (/\.json$/i.test(fileName)) return 'application/json'

  if (/\.csv$/i.test(fileName)) return 'text/csv'

  if (/\.tsv$/i.test(fileName)) return 'text/tab-separated-values'

  if (/\.txt$/i.test(fileName)) return 'text/plain'

  if (/\.xlsx$/i.test(fileName))
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

  return 'application/octet-stream'
}
