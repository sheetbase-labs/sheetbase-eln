import { z } from 'zod'

import { t } from '#/copy'

export const WEB_CALL_METHODS = ['GET', 'POST'] as const

export type WebCallMethod = (typeof WEB_CALL_METHODS)[number]

export const WEB_CALL_TIMEOUT_MS = 20_000

export const WEB_CALL_RETRIES = 3

export const WEB_CALL_MAX_BYTES = 8 * 1024 * 1024

export const WEB_CALL_MAX_PATH = 2000

export const WEB_CONNECTION_KEY_RE = /^[a-z][a-z0-9-]{0,48}$/
export const WEB_SECRET_NAME_RE = /^[A-Za-z][A-Za-z0-9_]{0,48}$/
const ITEMS_PATH_RE = /^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)*$/
const PLACEHOLDER_RE = /\{parameters\.([a-z][a-z0-9_]{0,47})\}/g

export interface PipelineWebCall {
  connection: string
  method: WebCallMethod

  path: string

  secret?: string

  body?: Record<string, z.core.util.JSONType>

  itemsPath?: string
}

const webCallSchema = z.looseObject({
  connection: z.string().regex(WEB_CONNECTION_KEY_RE),
  method: z.enum(WEB_CALL_METHODS),
  path: z
    .string()
    .regex(/^\/\S*$/)
    .max(WEB_CALL_MAX_PATH),
  secret: z.string().regex(WEB_SECRET_NAME_RE).optional(),
  itemsPath: z
    .union([z.literal(''), z.string().regex(ITEMS_PATH_RE)])
    .optional(),
  body: z.record(z.string(), z.json()).optional(),
})

const FIELD_MESSAGES = {
  connection: 'features.pipelineConnections.config.needsConnection',
  method: 'features.pipelineConnections.config.needsMethod',
  path: 'features.pipelineConnections.config.needsPath',
  secret: 'features.pipelineConnections.config.needsSecretName',
  itemsPath: 'features.pipelineConnections.config.needsItemsPath',
  body: 'features.pipelineConnections.config.bodyIsObject',
} as const

const isField = (name: PropertyKey): name is keyof typeof FIELD_MESSAGES =>
  Object.hasOwn(FIELD_MESSAGES, name)

type Json = z.core.util.JSONType

type JsonObject = { [key: string]: Json }

function kindOf(value: Json | undefined): 'text' | 'list' | 'object' | 'other' {
  if (Array.isArray(value)) return 'list'

  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- A JSON value has no schema beyond its own shape; this reads it once for every walker below.
  const kind = typeof value

  if (kind === 'string') return 'text'

  return value !== null && kind === 'object' ? 'object' : 'other'
}

const isText = (value: Json | undefined): value is string =>
  kindOf(value) === 'text'

const isObject = (value: Json | undefined): value is JsonObject =>
  value !== undefined && value !== null && kindOf(value) === 'object'

export function placeholderNames(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER_RE)].map((match) => match[1])
}

const bodyText = (body: PipelineWebCall['body']): string =>
  body === undefined ? '' : JSON.stringify(body)

export function webCallProblem(
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- A stored step is checked by webCallSchema in the first line.
  raw: unknown,
  parameters: readonly string[],
): { field: string; message: string } | null {
  const decoded = webCallSchema.safeParse(raw)

  if (!decoded.success) {
    const field = decoded.error.issues.at(0)?.path.at(0)

    if (field === undefined || !isField(field))
      return {
        field: '',
        message: t('features.pipelineConnections.config.needsSettings'),
      }

    return { field, message: t(FIELD_MESSAGES[field]) }
  }

  const call = decoded.data

  if (call.body !== undefined && call.method === 'GET')
    return {
      field: 'body',
      message: t('features.pipelineConnections.config.getHasNoBody'),
    }

  const known = new Set(parameters)

  const unknown = placeholderNames(`${call.path}${bodyText(call.body)}`).find(
    (name) => !known.has(name),
  )

  if (unknown)
    return {
      field: 'path',
      message: t('features.pipelineConnections.config.unknownParameter', {
        name: unknown,
      }),
    }

  return null
}

type Parameters = Record<string, z.core.util.JSONType | undefined>

function parameterText(value: Json | undefined): string {
  if (value === undefined || value === null) return ''

  return isText(value) ? value : JSON.stringify(value)
}

export function resolveWebCallPath(
  path: string,
  parameters: Parameters,
): string {
  return path.replace(PLACEHOLDER_RE, (_whole, name: string) =>
    encodeURIComponent(parameterText(parameters[name])),
  )
}

export function resolveWebCallBody(
  body: PipelineWebCall['body'],
  parameters: Parameters,
): PipelineWebCall['body'] {
  if (!body) return body

  const fill = (value: Json): Json => {
    if (Array.isArray(value)) return value.map(fill)

    if (isText(value))
      return value.replace(PLACEHOLDER_RE, (_whole, name: string) =>
        parameterText(parameters[name]),
      )

    if (isObject(value))
      return Object.fromEntries(
        Object.entries(value).map(([key, entry]) => [key, fill(entry)]),
      )

    return value
  }

  return z.record(z.string(), z.json()).parse(fill(body))
}

type Row = Record<string, Json>

function flatten(value: Json): Json {
  const kind = kindOf(value)

  return kind === 'object' || kind === 'list' ? JSON.stringify(value) : value
}

function asRow(value: Json) {
  if (isObject(value))
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, flatten(entry)]),
    )

  return { value: flatten(value) }
}

export function rowsFromAnswer(
  answer: z.core.util.JSONType,
  itemsPath: string | undefined,
): Row[] | null {
  let found: z.core.util.JSONType | undefined = answer

  for (const part of itemsPath ? itemsPath.split('.') : []) {
    found =
      isObject(found) && Object.hasOwn(found, part) ? found[part] : undefined

    if (found === undefined) return null
  }

  return Array.isArray(found) ? found.map(asRow) : [asRow(found)]
}

export function webCallSummary(
  call: Pick<PipelineWebCall, 'method' | 'path'>,
  connectionName: string | undefined,
): string {
  const where = connectionName
    ? t('features.pipelineConnections.step.summary', {
        method: call.method,
        path: call.path,
        connection: connectionName,
      })
    : `${call.method} ${call.path}`

  return where
}
