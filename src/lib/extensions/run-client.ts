import { z } from 'zod'

import type { JsonObject, JsonValue } from '#/lib/workspace-admin'
import type { PluginRowBag, PluginValueBag } from './plugin-values'
import type { ActionResult, ScreenResult } from './screens'
import type { ExtensionColumnValueType } from './hooks'

export type PluginHookBody =
  | {
      kind: 'screen'
      extensionKey: string
      point: 'blocks' | 'panels'
      itemId: string
      context: PluginValueBag
      state?: unknown
      event?: { action: string; values: PluginValueBag } | null
    }
  | {
      kind: 'column'
      extensionKey: string
      itemId: string
      rows: PluginRowBag[]
    }
  | {
      kind: 'column-action'
      extensionKey: string
      itemId: string
      actionId: string
      rows: PluginRowBag[]
    }
  | {
      kind: 'row-action'
      extensionKey: string
      itemId: string
      rows: PluginRowBag[]
    }
  | {
      kind: 'place-action'
      extensionKey: string
      point: 'record-actions' | 'block-actions' | 'slash-commands'
      itemId: string
      context: PluginValueBag
    }
  | {
      kind: 'operation'
      extensionKey: string
      operationId: string
      input: PluginValueBag
    }

export type PluginHookAnswer =
  | ({ kind: 'screen'; durationMs: number } & ScreenResult)
  | {
      kind: 'column'
      values: Array<string | number | boolean | null>
      value: ExtensionColumnValueType
      durationMs: number
    }
  | ({ kind: 'action'; durationMs: number; insert?: string } & ActionResult)

const failureBodySchema = z.object({ error: z.string().optional() })

const answerBodySchema = z.record(z.string(), z.json())

async function readAnswer(response: Response): Promise<JsonObject | null> {
  return (
    answerBodySchema.safeParse(await response.json().catch(() => null)).data ??
    null
  )
}

function refusalSentence(answer: JsonObject | null): string {
  return (
    failureBodySchema.safeParse(answer).data?.error ??
    'The plugin could not do that.'
  )
}

export async function runPluginHook<T = PluginHookAnswer>(
  body: PluginHookBody,
  fetcher: typeof fetch = fetch,
): Promise<T> {
  const response = await fetcher('/api/plugins/run', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

  const answer = await readAnswer(response)

  if (!response.ok || !answer) throw new Error(refusalSentence(answer))

  // SAFETY: the route answers only after `parseScreenResult`/`parseActionResult`

  return answer as T
}

export async function runPluginHost(
  body: {
    extensionKey: string
    point: string
    name: string
    arguments: PluginValueBag
    confirmed: boolean
  },
  fetcher: typeof fetch = fetch,
): Promise<JsonValue> {
  const response = await fetcher('/api/plugins/host', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

  const answer = hostAnswerSchema.safeParse(
    await response.json().catch(() => null),
  ).data

  if (!response.ok || !answer) {
    const refusal = hostRefusalSchema.safeParse(answer?.error).data

    throw Object.assign(
      new Error(refusal?.message ?? 'The plugin could not do that.'),
      { code: refusal?.code },
    )
  }

  return answer.result ?? null
}

const hostAnswerSchema = z.object({
  result: z.json().optional(),
  error: z.json().optional(),
})

const hostRefusalSchema = z.union([
  z.string().transform((sentence) => ({ message: sentence, code: undefined })),
  z.object({ message: z.string().optional(), code: z.string().optional() }),
])

export interface HostConfirmation {
  index: number
  name: string

  action: string | null

  summary: string | null
}

const confirmationSchema = z.object({
  index: z.number(),
  name: z.string(),
  action: z.string().nullable(),
  summary: z.string().nullable(),
})

const operationAnswerSchema = z.looseObject({
  error: z.string().optional(),
  confirm: confirmationSchema.optional(),
  hostResults: z.array(z.json()).optional(),
})

export async function runPluginOperation<T = { output: unknown }>(
  body: {
    extensionKey: string
    operationId: string
    input: PluginValueBag
  },
  ask: (confirmation: HostConfirmation) => Promise<boolean>,
  declined: string,
  fetcher: typeof fetch = fetch,
): Promise<T> {
  let hostResults: JsonValue[] | undefined
  const approved: number[] = []

  for (;;) {
    const request: PluginValueBag = { kind: 'operation', ...body }

    if (hostResults) request.hostResults = hostResults

    if (approved.length > 0) request.approved = approved

    const response = await fetcher('/api/plugins/run', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    })

    const answer = operationAnswerSchema.safeParse(
      await response.json().catch(() => null),
    ).data

    if (response.status === 409 && answer?.confirm) {
      if (!(await ask(answer.confirm))) throw new Error(declined)

      hostResults = answer.hostResults
      approved.push(answer.confirm.index)
      continue
    }

    if (!response.ok || !answer)
      throw new Error(answer?.error ?? 'The plugin could not do that.')

    // SAFETY: the operation answer carries the values the plugin declared and

    return answer as T
  }
}
