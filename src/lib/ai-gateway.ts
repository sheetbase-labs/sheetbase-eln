import { FIND_TOOLS_NAME } from './assistant-tool-select'
import { z } from 'zod'

import { parsePluginName } from './extensions/points'
import type { AiContextActor, AiContextEnvelope } from './ai-context'
import type { AiCitation } from './ai-retrieval'
import {
  AGENT_OPERATION_TOOL_NAMES,
  ASSISTANT_PROPOSE_TOOL_NAMES,
  ASSISTANT_READ_TOOL_NAMES,
  fromWireToolName,
} from './agent-tool-catalogue'
import { logger, redact } from './logger'
import type {
  ProviderMessage,
  ProviderStreamChunk,
  ProviderToolCall,
  ProviderToolDef,
} from './ai-providers/types'
import { turnChars } from './ai-providers/types'
import { MODEL_ERROR_CODES, MODEL_NAMES, metrics } from './metrics'
import type { MetricsRegistry, ModelErrorCode, ModelName } from './metrics'

export const GATEWAY_MODELS = MODEL_NAMES

export type GatewayModel = ModelName

export const GATEWAY_TOOLS = AGENT_OPERATION_TOOL_NAMES

export type GatewayTool = (typeof GATEWAY_TOOLS)[number]

export type GatewayErrorCode = ModelErrorCode

export class ModelGatewayError extends Error {
  readonly code: GatewayErrorCode
  constructor(
    code: GatewayErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options)
    this.name = 'ModelGatewayError'
    this.code = code
  }
}

export interface ModelRequest {
  prompt: string

  maxTokens: number

  citationIds: string[]

  messages?: ProviderMessage[]

  instructions?: string

  tools?: ProviderToolDef[]

  signal?: AbortSignal
}

export interface ModelResponse {
  text: string
  tokensUsed: number
  costMicrousd: number
}

export interface ModelProvider {
  readonly name: string
  complete: (request: ModelRequest) => Promise<ModelResponse>

  stream?: (request: ModelRequest) => AsyncIterable<ProviderStreamChunk>

  readonly supportsTools?: boolean
}

export const MODEL_MICROUSD_PER_TOKEN: Record<GatewayModel, number> = {
  'sheetbase-assist-1': 2,
  'sheetbase-summarise-1': 1,
}

export const GATEWAY_CHARS_PER_TOKEN = 4

export const GATEWAY_EXCERPT_CHARS = 200

export function estimateTokensFromChars(chars: number): number {
  return Math.max(1, Math.ceil(chars / GATEWAY_CHARS_PER_TOKEN))
}

export function hashPrompt(prompt: string): string {
  let hash = 0xcbf29ce484222325n

  for (let i = 0; i < prompt.length; i++) {
    hash ^= BigInt(prompt.charCodeAt(i))
    hash = BigInt.asUintN(64, hash * 0x100000001b3n)
  }

  return hash.toString(16).padStart(16, '0')
}

function redactDebugExcerpt(prompt: string): string {
  const scrubbed = prompt
    .replace(/\bsk[_-][A-Za-z0-9_-]{4,}/g, '[redacted]')
    .replace(
      /(api[_-]?token|session[_-]?token|access[_-]?token|refresh[_-]?token|id[_-]?token|client[_-]?secret|password|secret|authorization|set-cookie|cookie|pgrst_jwt_secret|better_auth_secret|github_client_secret|postgres_password)\s*[:=]\s*[^\s,}]+/gi,
      '$1=[redacted]',
    )
    .replace(/(\btoken\b|\bbearer\b)\s*[:=]\s*[^\s,}]+/gi, '$1=[redacted]')

  return scrubbed.slice(0, GATEWAY_EXCERPT_CHARS)
}

export class StubModelProvider implements ModelProvider {
  readonly name: string
  private readonly cannedPrefix: string

  constructor(
    private readonly model: GatewayModel,
    cannedPrefix = 'Stub response',
  ) {
    this.name = `stub:${model}`
    this.cannedPrefix = cannedPrefix
  }

  async complete(request: ModelRequest): Promise<ModelResponse> {
    const refs =
      request.citationIds.length > 0 ? request.citationIds.join(', ') : 'none'

    const text = `${this.cannedPrefix} from ${this.model} (citations: ${refs}).`
    const tokensUsed = estimateTokensFromChars(text.length)

    return {
      text,
      tokensUsed,
      costMicrousd: tokensUsed * MODEL_MICROUSD_PER_TOKEN[this.model],
    }
  }
}

export interface GatewayLimits {
  maxTokens: number
  maxCostMicrousd: number

  usedTokens?: number
  usedCostMicrousd?: number
}

export interface CallModelInput {
  model: string
  tools: string[]
  contextEnvelope: AiContextEnvelope
  citations?: AiCitation[]
  limits: GatewayLimits

  messages?: ProviderMessage[]

  instructions?: string

  toolDefs?: ProviderToolDef[]

  signal?: AbortSignal

  includeDebugExcerpt?: boolean
}

export interface GatewayDeps {
  provider?: ModelProvider
  registry?: MetricsRegistry

  pricing?: Partial<Record<GatewayModel, number>>
}

export interface GatewayUsage {
  tokensUsed: number
  costMicrousd: number
  latencyMs: number
}

interface GatewayCallFields {
  model: GatewayModel
  tools: string[]
  actorKind: AiContextActor['kind']
  actorId: string
  promptHash: string
  promptChars: number
  estimatedTokens: number
  estimatedCostMicrousd: number
  citationIds: string[]
  toolNames?: string[]
  historyTurns?: number
  historyChars?: number
  debugPromptExcerpt?: string

  [field: string]: string | number | string[] | undefined
}

export interface GatewayResult {
  text: string
  model: GatewayModel

  citations: AiCitation[]
  usage: GatewayUsage
}

function isGatewayModel(model: string): model is GatewayModel {
  return GATEWAY_MODELS.some((known) => known === model)
}

function isGatewayTool(tool: string): tool is GatewayTool {
  return GATEWAY_TOOLS.some((known) => known === tool)
}

export function buildGatewayPrompt(
  envelope: AiContextEnvelope,
  citations: AiCitation[],
): string {
  const lines = [
    `# Sheetbase model context (v${envelope.version})`,
    `workspace: ${envelope.workspace.id}`,
  ]

  for (const object of envelope.objects) {
    lines.push(
      `## [${object.kind}:${object.id}] ${object.title} (${object.freshness})`,
    )

    for (const section of object.sections) {
      lines.push(`### ${section.heading}`)
      lines.push(section.body)
    }
  }

  for (const omission of envelope.omissions) {
    lines.push(`- omitted ${omission.kind}:${omission.id} (${omission.reason})`)
  }

  const ids = citations.map((citation) => citation.stableId)
  lines.push(`citations: ${ids.length > 0 ? ids.join(', ') : 'none'}`)

  return lines.join('\n')
}

interface ProviderFailureFields {
  providerCode?: string
  providerId?: string
  providerStatus?: number
  providerDetail?: string
}

const providerFailure = z.looseObject({
  code: z.string().optional(),
  providerId: z.string().optional(),
  status: z.number().optional(),
  detail: z.string().optional(),
})

function providerFailureFields(cause: unknown): ProviderFailureFields {
  const decoded = providerFailure.safeParse(cause)

  if (!decoded.success) return {}

  const fields: ProviderFailureFields = {}

  if (decoded.data.code !== undefined) fields.providerCode = decoded.data.code

  if (decoded.data.providerId !== undefined)
    fields.providerId = decoded.data.providerId

  if (decoded.data.status !== undefined)
    fields.providerStatus = decoded.data.status

  if (decoded.data.detail) fields.providerDetail = decoded.data.detail

  return fields
}

function reject(
  registry: MetricsRegistry,
  model: string,
  code: GatewayErrorCode,
  reason: string,
  actor: AiContextActor,
): never {
  registry.modelCalls.inc({ model, outcome: 'rejected' })
  registry.modelErrors.inc({ model, code })
  logger.warn(
    'ai.gateway.rejected',
    redact({ code, reason, model, actorKind: actor.kind, actorId: actor.id }),
  )
  throw new ModelGatewayError(code, reason)
}

interface PreparedCall {
  model: GatewayModel
  registry: MetricsRegistry
  citations: AiCitation[]
  citationIds: string[]
  prompt: string
  promptHash: string
  usedTokens: number
  usedCostMicrousd: number
}

function prepareCall(
  actor: AiContextActor,
  input: CallModelInput,
  deps: GatewayDeps,
): PreparedCall {
  const registry = deps.registry ?? metrics
  const citations = input.citations ?? []

  if (!actor.id) {
    throw new ModelGatewayError(
      'actor_mismatch',
      'callModel requires a concrete actor',
    )
  }

  if (!isGatewayModel(input.model)) {
    reject(
      registry,
      input.model,
      'model_not_allowed',
      `model '${input.model}' is not allowlisted`,
      actor,
    )
  }

  const model = input.model

  for (const tool of input.tools) {
    if (!isGatewayTool(tool)) {
      reject(
        registry,
        model,
        'tool_not_allowed',
        `tool '${tool}' is not allowlisted`,
        actor,
      )
    }
  }

  for (const def of input.toolDefs ?? []) {
    const original = fromWireToolName(def.name)

    if (
      def.name !== FIND_TOOLS_NAME &&
      !ASSISTANT_READ_TOOL_NAMES.includes(original) &&
      !ASSISTANT_PROPOSE_TOOL_NAMES.includes(original) &&
      parsePluginName(original) === null
    ) {
      reject(
        registry,
        model,
        'tool_not_allowed',
        `tool '${original}' is not on the assistant tool allowlist`,
        actor,
      )
    }
  }

  const envelope = input.contextEnvelope

  if (envelope.actor.kind !== actor.kind || envelope.actor.id !== actor.id) {
    reject(
      registry,
      model,
      'actor_mismatch',
      'context envelope actor does not match the calling actor',
      actor,
    )
  }

  const usedTokens = input.limits.usedTokens ?? 0
  const usedCostMicrousd = input.limits.usedCostMicrousd ?? 0

  const historyChars =
    (input.messages ?? []).reduce(
      (total, turn) =>
        total +
        turnChars(turn) +
        ('toolCalls' in turn
          ? turn.toolCalls.reduce((n, call) => n + call.arguments.length, 0)
          : 0),
      0,
    ) +
    (input.toolDefs ? JSON.stringify(input.toolDefs).length : 0) +
    (input.instructions?.length ?? 0)

  const estimatedTokens = estimateTokensFromChars(
    envelope.budgets.usage.chars + historyChars,
  )

  const costPerToken = deps.pricing?.[model] ?? MODEL_MICROUSD_PER_TOKEN[model]
  const estimatedCostMicrousd = Math.ceil(estimatedTokens * costPerToken)

  if (usedTokens + estimatedTokens > input.limits.maxTokens) {
    reject(
      registry,
      model,
      'budget_exhausted',
      'estimated tokens exceed the call token budget',
      actor,
    )
  }

  if (usedCostMicrousd + estimatedCostMicrousd > input.limits.maxCostMicrousd) {
    reject(
      registry,
      model,
      'budget_exhausted',
      'estimated cost exceeds the call cost budget',
      actor,
    )
  }

  const prompt = buildGatewayPrompt(envelope, citations)
  const promptHash = hashPrompt(prompt)
  const citationIds = citations.map((citation) => citation.stableId)

  const callFields: GatewayCallFields = {
    model,
    tools: input.tools,
    actorKind: actor.kind,
    actorId: actor.id,
    promptHash,
    promptChars: prompt.length,
    estimatedTokens,
    estimatedCostMicrousd,
    citationIds,
  }

  if (input.toolDefs && input.toolDefs.length > 0) {
    callFields.toolNames = input.toolDefs.map((def) => def.name)
  }

  if (input.messages && input.messages.length > 0) {
    callFields.historyTurns = input.messages.length
    callFields.historyChars = historyChars
  }

  if (input.includeDebugExcerpt === true) {
    callFields.debugPromptExcerpt = redactDebugExcerpt(prompt)
  }

  logger.info('ai.gateway.call', redact(callFields))

  return {
    model,
    registry,
    citations,
    citationIds,
    prompt,
    promptHash,
    usedTokens,
    usedCostMicrousd,
  }
}

export async function callModel(
  actor: AiContextActor,
  input: CallModelInput,
  deps: GatewayDeps = {},
): Promise<GatewayResult> {
  const {
    model,
    registry,
    citations,
    citationIds,
    prompt,
    promptHash,
    usedTokens,
    usedCostMicrousd,
  } = prepareCall(actor, input, deps)

  const provider = deps.provider ?? new StubModelProvider(model)
  const startedAt = Date.now()
  let response: ModelResponse

  try {
    response = await provider.complete({
      prompt,
      maxTokens: input.limits.maxTokens - usedTokens,
      citationIds,
      messages: input.messages,
      instructions: input.instructions,
      signal: input.signal,
    })
  } catch (cause) {
    registry.modelCalls.inc({ model, outcome: 'error' })
    registry.modelErrors.inc({ model, code: 'provider_error' })
    logger.warn(
      'ai.gateway.rejected',
      redact({
        code: 'provider_error',
        model,
        promptHash,
        ...providerFailureFields(cause),
      }),
    )
    throw new ModelGatewayError('provider_error', 'model provider failed', {
      cause,
    })
  }

  const latencyMs = Date.now() - startedAt
  registry.modelDuration.observe({ model }, latencyMs / 1000)
  registry.modelCost.inc({ model }, response.costMicrousd)

  if (
    usedTokens + response.tokensUsed > input.limits.maxTokens ||
    usedCostMicrousd + response.costMicrousd > input.limits.maxCostMicrousd
  ) {
    registry.modelCalls.inc({ model, outcome: 'rejected' })
    registry.modelErrors.inc({ model, code: 'budget_exhausted' })
    logger.warn(
      'ai.gateway.rejected',
      redact({ code: 'budget_exhausted', model, promptHash }),
    )
    throw new ModelGatewayError(
      'budget_exhausted',
      'actual provider usage exceeded the call budget',
    )
  }

  registry.modelCalls.inc({ model, outcome: 'ok' })
  logger.info(
    'ai.gateway.result',
    redact({
      model,
      promptHash,
      tokensUsed: response.tokensUsed,
      costMicrousd: response.costMicrousd,
      latencyMs,
      citationIds,
    }),
  )

  return {
    text: response.text,
    model,
    citations,
    usage: {
      tokensUsed: response.tokensUsed,
      costMicrousd: response.costMicrousd,
      latencyMs,
    },
  }
}

export type GatewayStreamEvent =
  | { type: 'text'; delta: string }
  | ({ type: 'tool_call' } & ProviderToolCall)
  | { type: 'finish'; usage: GatewayUsage; model: GatewayModel }

export async function* streamModel(
  actor: AiContextActor,
  input: CallModelInput,
  deps: GatewayDeps = {},
): AsyncGenerator<GatewayStreamEvent, void, void> {
  const {
    model,
    registry,
    citationIds,
    prompt,
    promptHash,
    usedTokens,
    usedCostMicrousd,
  } = prepareCall(actor, input, deps)

  const provider: ModelProvider = deps.provider ?? new StubModelProvider(model)

  const request: ModelRequest = {
    prompt,
    maxTokens: input.limits.maxTokens - usedTokens,
    citationIds,
    messages: input.messages,
    instructions: input.instructions,
    tools:
      provider.supportsTools === true && input.toolDefs?.length
        ? input.toolDefs
        : undefined,
    signal: input.signal,
  }

  const startedAt = Date.now()
  let emittedChars = 0
  let usage: { tokensUsed: number; costMicrousd: number } | null = null

  try {
    const chunks: AsyncIterable<ProviderStreamChunk> = provider.stream
      ? provider.stream(request)
      : (async function* () {
          const response = await provider.complete(request)
          yield { type: 'text', delta: response.text } as const
          yield {
            type: 'usage',
            tokensUsed: response.tokensUsed,
            costMicrousd: response.costMicrousd,
          } as const
        })()

    for await (const chunk of chunks) {
      if (chunk.type === 'text') {
        emittedChars += chunk.delta.length
        yield { type: 'text', delta: chunk.delta }
      } else if (chunk.type === 'tool_call') {
        emittedChars += chunk.arguments.length
        yield chunk
      } else {
        usage = {
          tokensUsed: chunk.tokensUsed,
          costMicrousd: chunk.costMicrousd,
        }
      }
    }
  } catch (cause) {
    if (input.signal?.aborted) {
      registry.modelCalls.inc({ model, outcome: 'ok' })
      logger.info(
        'ai.gateway.result',
        redact({
          model,
          promptHash,
          aborted: true,
          latencyMs: Date.now() - startedAt,
          citationIds,
        }),
      )

      return
    }

    registry.modelCalls.inc({ model, outcome: 'error' })
    registry.modelErrors.inc({ model, code: 'provider_error' })
    logger.warn(
      'ai.gateway.rejected',
      redact({
        code: 'provider_error',
        model,
        promptHash,
        ...providerFailureFields(cause),
      }),
    )
    throw new ModelGatewayError('provider_error', 'model provider failed', {
      cause,
    })
  }

  const latencyMs = Date.now() - startedAt

  const finalUsage = usage ?? {
    tokensUsed:
      estimateTokensFromChars(prompt.length) +
      estimateTokensFromChars(emittedChars),
    costMicrousd: 0,
  }

  registry.modelDuration.observe({ model }, latencyMs / 1000)
  registry.modelCost.inc({ model }, finalUsage.costMicrousd)

  if (
    usedTokens + finalUsage.tokensUsed > input.limits.maxTokens ||
    usedCostMicrousd + finalUsage.costMicrousd > input.limits.maxCostMicrousd
  ) {
    registry.modelErrors.inc({ model, code: 'budget_exhausted' })
    logger.warn(
      'ai.gateway.rejected',
      redact({
        code: 'budget_exhausted',
        reason: 'streamed usage exceeded the call budget',
        model,
        promptHash,
      }),
    )
  }

  registry.modelCalls.inc({ model, outcome: 'ok' })
  logger.info(
    'ai.gateway.result',
    redact({
      model,
      promptHash,
      tokensUsed: finalUsage.tokensUsed,
      costMicrousd: finalUsage.costMicrousd,
      latencyMs,
      citationIds,
      streamed: true,
    }),
  )
  yield {
    type: 'finish',
    model,
    usage: { ...finalUsage, latencyMs },
  }
}

export const GATEWAY_ERROR_CODES = MODEL_ERROR_CODES
