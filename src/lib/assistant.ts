import { z } from 'zod'

import { recordRefsIn } from './record-ref-pattern'
import { AI_OBJECT_REF_KINDS, assembleAiContext } from './ai-context'
import type {
  AiContextActor,
  AiContextEnvelope,
  AiFreshness,
  AiObjectRef,
  AiObjectRefKind,
  AiVersionPin,
} from './ai-context'
import {
  ModelGatewayError,
  StubModelProvider,
  callModel,
  streamModel,
} from './ai-gateway'
import type {
  GatewayModel,
  GatewayStreamEvent,
  GatewayUsage,
  ModelProvider,
} from './ai-gateway'
import type {
  ChatTurn,
  ProviderMessage,
  ProviderToolDef,
} from './ai-providers/types'
import { ASSISTANT_MAX_QUESTION_CHARS } from './assistant-chat'
import {
  ATTACHMENT_MAX_FILES,
  attachmentsBlock,
  chatAttachmentSchema,
} from './assistant-attachments'
import {
  ASSISTANT_READ_TOOL_NAMES,
  fromWireToolName,
} from './agent-tool-catalogue'
import { AnswerCleaner, EMPTY_ANSWER_MESSAGE } from './assistant-output'
import { aiReadiness, aiReadinessMessage } from './ai-settings'
import type { AiReadiness, WorkspaceAiSettings } from './ai-settings'
import { defaultAiFeatureFlags } from './ai-feature-flags'
import type { AiFeatureFlags } from './ai-feature-flags'
import type { PublicProviderProfile } from './ai-providers/profiles'
import type { DataClient } from './data-client'
import type { AssistantProposal } from './assistant-proposals'

export { ASSISTANT_MAX_QUESTION_CHARS }

export const ASSISTANT_MAX_OBJECT_REFS = 8
export const ASSISTANT_CONTEXT_BUDGET_CHARS = 6_000
export const ASSISTANT_MAX_SAMPLE_ROWS = 3

export const askAssistantSchema = z.strictObject({
  workspaceId: z.string().uuid(),
  question: z.string().min(1).max(ASSISTANT_MAX_QUESTION_CHARS),
  objectRefs: z
    .array(
      z.strictObject({
        kind: z.enum(AI_OBJECT_REF_KINDS),
        id: z.string().uuid(),
        pinnedVersionId: z.string().uuid().nullish(),
      }),
    )
    .max(ASSISTANT_MAX_OBJECT_REFS)
    .default([]),
})

export type AskAssistantInput = z.infer<typeof askAssistantSchema>

export const ASSISTANT_MAX_HISTORY_TURNS = 20

export const ASSISTANT_SENT_HISTORY_TURNS = 8

export const ASSISTANT_OLD_TURN_CHARS = 1_200

export const ASSISTANT_OLD_TOOL_RESULT_CHARS = 1_500

export const ASSISTANT_MAX_HISTORY_TURN_CHARS = 4_000

const objectRefSchema = z.strictObject({
  kind: z.enum(AI_OBJECT_REF_KINDS),
  id: z.string().uuid(),
  pinnedVersionId: z.string().uuid().nullish(),
})

export const assistantChatSchema = z
  .strictObject({
    workspaceId: z.string().uuid(),
    messages: z
      .array(
        z.strictObject({
          role: z.enum(['user', 'assistant']),
          content: z.string().min(1).max(ASSISTANT_MAX_HISTORY_TURN_CHARS),
        }),
      )
      .min(1)
      .max(ASSISTANT_MAX_HISTORY_TURNS * 2),
    objectRefs: z
      .array(objectRefSchema)
      .max(ASSISTANT_MAX_OBJECT_REFS)
      .default([]),

    timeZone: z.string().min(1).max(64).optional(),

    attachments: z
      .array(chatAttachmentSchema)
      .max(ATTACHMENT_MAX_FILES)
      .default([]),

    panes: z
      .array(
        z.strictObject({
          path: z.string().min(1).max(200),
          title: z.string().min(1).max(80),
          identifier: z.string().max(40).optional(),
          active: z.boolean(),
        }),
      )
      .max(8)
      .optional(),

    page: z
      .strictObject({
        path: z.string().min(1).max(200),
        title: z.string().min(1).max(80),
      })
      .optional(),
  })
  .refine((input) => input.messages.at(-1)?.role === 'user', {
    message: 'The last message must be a question.',
  })
  .refine(
    (input) =>
      (input.messages.at(-1)?.content.length ?? 0) <=
      ASSISTANT_MAX_QUESTION_CHARS,
    { message: 'The question is too long.' },
  )

export type AssistantChatInput = z.infer<typeof assistantChatSchema>

export function trimHistory(messages: ChatTurn[]): ChatTurn[] {
  const kept = messages.slice(-ASSISTANT_SENT_HISTORY_TURNS)

  const recent = kept.map((turn, index) => ({
    role: turn.role,

    content: turn.content.slice(
      0,
      index >= kept.length - 2
        ? ASSISTANT_MAX_HISTORY_TURN_CHARS
        : ASSISTANT_OLD_TURN_CHARS,
    ),
  }))

  while (recent.length > 0 && recent[0]?.role !== 'user') recent.shift()

  return recent
}

export interface AssistantSource {
  kind: AiObjectRefKind
  id: string
  title: string
  deepLink: string | null
  freshness: AiFreshness
  pins: AiVersionPin[]
}

export interface AssistantUsage {
  tokensUsed: number
  costMicrousd: number
  latencyMs: number
}

export type AskAssistantResult =
  | {
      status: 'ok'
      text: string
      model: GatewayModel
      mode: 'built-in' | 'provider'
      providerProfile: string | null
      sources: AssistantSource[]
      omissions: number
      usage: AssistantUsage
      generated: true
    }
  | {
      status: 'unavailable'
      reason: Extract<AiReadiness, { ready: false }>['reason']
      message: string
    }
  | {
      status: 'error'
      code:
        | 'provider_unavailable'
        | 'provider_error'
        | 'gateway_error'
        | 'context_error'
      message: string
    }

export interface AssistantDeps {
  actor: AiContextActor
  workspaceId: string
  settings: WorkspaceAiSettings
  featureFlags?: AiFeatureFlags
  profiles: PublicProviderProfile[]
  providerConfigError: string | null
  client: DataClient

  provider?: ModelProvider

  pricing?: number

  toolkit?: AssistantToolkit
}

export interface ToolRunResult {
  text: string
  isError: boolean

  proposal?: AssistantProposal
}

export interface AssistantToolkit {
  defs: ProviderToolDef[]

  select?: (text: string) => ProviderToolDef[]

  instructions: string

  run: (name: string, argumentsJson: string) => Promise<ToolRunResult>
}

export const ASSISTANT_MAX_STEPS = 24

export const ASSISTANT_MAX_CALLS_PER_STEP = 10

function toObjectRef(
  ref: AskAssistantInput['objectRefs'][number],
): AiObjectRef {
  return {
    kind: ref.kind,
    id: ref.id,
    pinnedVersionId: ref.pinnedVersionId ?? null,
  }
}

export type Failure = Extract<
  AskAssistantResult,
  { status: 'unavailable' | 'error' }
>

export interface Prepared {
  envelope: AiContextEnvelope
  provider: ModelProvider
  mode: 'built-in' | 'provider'
  providerProfile: string | null
  sources: AssistantSource[]
}

export async function prepare(
  input: { objectRefs: AskAssistantInput['objectRefs'] },
  deps: AssistantDeps,
): Promise<Failure | Prepared> {
  const readiness = aiReadiness(
    deps.settings,
    deps.profiles,
    deps.providerConfigError,
    deps.featureFlags ?? defaultAiFeatureFlags(),
  )

  if (!readiness.ready) {
    return {
      status: 'unavailable',
      reason: readiness.reason,
      message: aiReadinessMessage(readiness),
    }
  }

  if (readiness.mode === 'provider' && !deps.provider) {
    return {
      status: 'error',
      code: 'provider_unavailable',
      message: 'The selected provider could not be constructed.',
    }
  }

  let envelope: AiContextEnvelope

  try {
    envelope = await assembleAiContext(deps.client, deps.actor, {
      workspaceId: deps.workspaceId,
      objectRefs: input.objectRefs.map(toObjectRef),
      budgets: {
        maxCharsTotal: ASSISTANT_CONTEXT_BUDGET_CHARS,
        maxRowsPerDataset: ASSISTANT_MAX_SAMPLE_ROWS,
      },
    })
  } catch {
    return {
      status: 'error',
      code: 'context_error',
      message: 'Sheetbase context could not be assembled for this request.',
    }
  }

  const provider =
    readiness.mode === 'provider' && deps.provider
      ? deps.provider
      : new StubModelProvider(
          deps.settings.model,
          'Built-in deterministic answer',
        )

  return {
    envelope,
    provider,
    mode: readiness.mode,
    providerProfile: readiness.mode === 'provider' ? readiness.profileId : null,
    sources: envelope.objects.map((object) => ({
      kind: object.kind,
      id: object.id,
      title: object.title,
      deepLink: object.deepLink,
      freshness: object.freshness,
      pins: object.pins,
    })),
  }
}

const PROVIDER_STATUS_MESSAGES: Record<number, string> = {
  401: 'The AI provider rejected its key. An admin needs to replace it in the deployment settings.',
  403: 'The AI provider rejected its key. An admin needs to replace it in the deployment settings.',
  402: 'The AI provider account is out of credit. An admin needs to top it up.',
  429: 'The AI provider is busy right now. Try again in a minute.',
}

/** What to tell the person when the provider call failed, from its HTTP status. */
export function providerFailureMessage(cause: unknown): string {
  const status =
    typeof cause === 'object' && cause !== null && 'cause' in cause
      ? (cause as { cause?: { status?: unknown } }).cause?.status
      : undefined

  return (
    (typeof status === 'number' ? PROVIDER_STATUS_MESSAGES[status] : undefined) ??
    'The selected provider did not return an answer.'
  )
}

export function gatewayFailure(cause: unknown): Failure {
  if (cause instanceof ModelGatewayError) {
    if (cause.code === 'provider_error') {
      return {
        status: 'error',
        code: 'provider_error',
        message: providerFailureMessage(cause),
      }
    }

    return {
      status: 'error',
      code: 'gateway_error',
      message:
        cause.code === 'budget_exhausted'
          ? 'This request exceeds the workspace AI budget.'
          : 'The AI policy rejected this request.',
    }
  }

  return {
    status: 'error',
    code: 'provider_error',
    message: 'The selected provider did not return an answer.',
  }
}

export function pricingFor(
  prepared: Prepared,
  deps: AssistantDeps,
): Partial<Record<GatewayModel, number>> | undefined {
  return prepared.mode === 'provider' && deps.pricing !== undefined
    ? { [deps.settings.model]: deps.pricing }
    : undefined
}

export async function askAssistant(
  input: AskAssistantInput,
  deps: AssistantDeps,
): Promise<AskAssistantResult> {
  const prepared = await prepare(input, deps)

  if ('status' in prepared) return prepared

  try {
    const result = await callModel(
      deps.actor,
      {
        model: deps.settings.model,
        tools: [],
        contextEnvelope: prepared.envelope,
        citations: [],
        messages: [{ role: 'user', content: input.question }],
        limits: {
          maxTokens: deps.settings.maxTokensPerCall,
          maxCostMicrousd: deps.settings.maxCostMicrousdPerCall,
        },
      },
      { provider: prepared.provider, pricing: pricingFor(prepared, deps) },
    )

    return {
      status: 'ok',
      text: result.text,
      model: result.model,
      mode: prepared.mode,
      providerProfile: prepared.providerProfile,
      sources: prepared.sources,
      omissions: prepared.envelope.omissions.length,
      usage: result.usage,
      generated: true,
    }
  } catch (error) {
    return gatewayFailure(error)
  }
}

export type AssistantStreamEvent =
  | { type: 'text'; delta: string }
  | {
      type: 'tool'
      id: string

      name: string
      phase: 'start' | 'end'

      input?: unknown
      ok?: boolean

      refs?: string[]

      error?: string

      proposal?: AssistantProposal
    }
  | { type: 'finish'; usage: GatewayUsage }

export type AssistantStreamStart =
  | Failure
  | {
      status: 'ok'
      mode: 'built-in' | 'provider'
      providerProfile: string | null
      sources: AssistantSource[]
      omissions: number

      events: AsyncGenerator<AssistantStreamEvent, void, void>
    }

function parseJson(text: string): z.core.util.JSONType | undefined {
  try {
    // SAFETY: JSON.parse returns exactly the ECMAScript values a JSON text can express, which is JSONType.
    return JSON.parse(text) as z.core.util.JSONType
  } catch {
    return undefined
  }
}

export function panesLine(panes: AssistantChatInput['panes']): string | null {
  if (!panes || panes.length === 0) return null

  const clean = (text: string) =>
    text.replaceAll(/[^\p{L}\p{N} ·&'.,:/?=-]/gu, '')

  const lines = panes.map(
    (pane) =>
      `- ${pane.active ? '(focused) ' : ''}${clean(pane.title)}${pane.identifier ? ` ${clean(pane.identifier)}` : ''} (${clean(pane.path)})`,
  )

  return `These pages are open in the person's panes right now. "This", "that one", "the milestones", "the notebook" mean what these show, the focused one first. To see what is in one, read that record with the record read tool; do not say you cannot see it. Never show the person an address or id from this list: name the page or its ID.\n${lines.join('\n')}`
}

export function pageLine(page: AssistantChatInput['page']): string | null {
  if (!page) return null
  const path = page.path.replaceAll(/[^\w/?=&.,:-]/g, '')

  return `The person is on the ${page.title.replaceAll(/[^\p{L}\p{N} ·&'-]/gu, '')} page (${path}). Questions about "this", "here" or "these" are about what that page shows.`
}

export async function streamAssistant(
  input: Omit<AssistantChatInput, 'attachments'> & {
    attachments?: AssistantChatInput['attachments']
  },
  deps: AssistantDeps,
  signal?: AbortSignal,
): Promise<AssistantStreamStart> {
  const prepared = await prepare(input, deps)

  if ('status' in prepared) return prepared
  const run: Prepared = prepared

  const toolkit =
    deps.toolkit && run.provider.supportsTools === true
      ? deps.toolkit
      : undefined

  const instructions = [
    toolkit
      ? toolkit.instructions
      : 'You have no tools and cannot look anything up beyond the supplied context.',
    pageLine(input.page),
    panesLine(input.panes),
    attachmentsBlock(input.attachments ?? []),
  ]
    .filter(Boolean)
    .join('\n\n')

  const messages: ProviderMessage[] = trimHistory(input.messages)

  const pictures = (input.attachments ?? []).flatMap((file) =>
    file.image ? [file.image] : [],
  )

  const lastTurn = messages.at(-1)

  if (pictures.length > 0 && lastTurn?.role === 'user') {
    messages[messages.length - 1] = { ...lastTurn, images: pictures }
  }

  const spent = { tokens: 0, cost: 0, latencyMs: 0 }

  const selectionText = [
    input.messages.filter((turn) => turn.role === 'user').at(-1)?.content ?? '',
    input.page ? `${input.page.title} ${input.page.path}` : '',
  ].join(' ')

  function step(withTools: boolean) {
    return streamModel(
      deps.actor,
      {
        model: deps.settings.model,
        tools: [],
        toolDefs: withTools
          ? (toolkit?.select?.(selectionText) ?? toolkit?.defs)
          : undefined,
        contextEnvelope: run.envelope,
        citations: [],
        messages,
        instructions,
        signal,
        limits: {
          maxTokens: deps.settings.maxTokensPerCall,
          maxCostMicrousd: deps.settings.maxCostMicrousdPerCall,
          usedTokens: spent.tokens,
          usedCostMicrousd: spent.cost,
        },
      },
      { provider: run.provider, pricing: pricingFor(run, deps) },
    )
  }

  const firstStep = step(toolkit !== undefined)
  let first: IteratorResult<GatewayStreamEvent, void>

  try {
    first = await firstStep.next()
  } catch (error) {
    return gatewayFailure(error)
  }

  async function* events(): AsyncGenerator<AssistantStreamEvent, void, void> {
    let anyContent = false
    let gateway = firstStep
    let pending = first

    for (let index = 0; index < ASSISTANT_MAX_STEPS; index++) {
      const cleaner = new AnswerCleaner()
      const calls: Array<{ id: string; name: string; arguments: string }> = []
      let stepText = ''

      for (;;) {
        const event = pending

        if (event.done) break
        const value = event.value

        if (value.type === 'text') {
          const safe = cleaner.push(value.delta)

          if (safe !== '') {
            stepText += safe
            yield { type: 'text', delta: safe }
          }
        } else if (value.type === 'tool_call') {
          calls.push({
            id: value.id,
            name: value.name,
            arguments: value.arguments,
          })
        } else {
          const tail = cleaner.finish()

          if (tail !== '') {
            stepText += tail
            yield { type: 'text', delta: tail }
          }

          spent.tokens += value.usage.tokensUsed
          spent.cost += value.usage.costMicrousd
          spent.latencyMs += value.usage.latencyMs
        }

        pending = await gateway.next()
      }

      if (cleaner.hasContent) anyContent = true

      const canContinue =
        toolkit !== undefined && index < ASSISTANT_MAX_STEPS - 1

      if (calls.length === 0 || !canContinue) break

      messages.push({
        role: 'assistant',
        content: stepText,
        toolCalls: calls,
      })

      const started = new Map<string, Promise<ToolRunResult>>()

      for (const [position, call] of calls.entries()) {
        if (
          position < ASSISTANT_MAX_CALLS_PER_STEP &&
          ASSISTANT_READ_TOOL_NAMES.includes(fromWireToolName(call.name))
        ) {
          const job = toolkit.run(call.name, call.arguments)

          job.catch(() => undefined)
          started.set(call.id, job)
        }
      }

      const streamToolCall = async function* (
        position: number,
      ): AsyncGenerator<AssistantStreamEvent> {
        const call = calls.at(position)

        if (!call) return

        const name = fromWireToolName(call.name)
        const parsed = parseJson(call.arguments)
        yield { type: 'tool', id: call.id, name, phase: 'start', input: parsed }

        let result: ToolRunResult

        if (position >= ASSISTANT_MAX_CALLS_PER_STEP) {
          result = {
            text: 'Too many lookups at once. Ask for fewer things per step.',
            isError: true,
          }
        } else {
          try {
            result = await (started.get(call.id) ??
              toolkit.run(call.name, call.arguments))
          } catch {
            result = {
              text: 'Something went wrong while running it.',
              isError: true,
            }
          }
        }

        yield {
          type: 'tool',
          id: call.id,
          name,
          phase: 'end',
          ok: !result.isError,
          refs: result.isError ? undefined : recordRefsIn(result.text),
          error: result.isError ? result.text.trim().slice(0, 200) : undefined,
          proposal: result.proposal,
        }
        messages.push({
          role: 'tool',
          toolCallId: call.id,
          content: result.text,
        })

        yield* streamToolCall(position + 1)
      }

      yield* streamToolCall(0)

      for (const message of messages) {
        if (
          message.role === 'tool' &&
          message.content.length > ASSISTANT_OLD_TOOL_RESULT_CHARS &&
          !calls.some((call) => call.id === message.toolCallId)
        ) {
          message.content = `${message.content.slice(0, ASSISTANT_OLD_TOOL_RESULT_CHARS)}\n…[earlier result cut]`
        }
      }

      gateway = step(index + 1 < ASSISTANT_MAX_STEPS - 1)
      pending = await gateway.next()
    }

    if (!anyContent) yield { type: 'text', delta: EMPTY_ANSWER_MESSAGE }
    yield {
      type: 'finish',
      usage: {
        tokensUsed: spent.tokens,
        costMicrousd: spent.cost,
        latencyMs: spent.latencyMs,
      },
    }
  }

  return {
    status: 'ok',
    mode: run.mode,
    providerProfile: run.providerProfile,
    sources: run.sources,
    omissions: run.envelope.omissions.length,
    events: events(),
  }
}
