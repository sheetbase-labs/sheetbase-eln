export type ProviderKind =
  'openrouter' | 'anthropic' | 'openai-compatible' | 'local'

export interface ProviderPricing {
  inputMicrousdPerMillionTokens: number
  outputMicrousdPerMillionTokens: number
}

export interface ProviderProfile {
  id: string
  label: string
  kind: ProviderKind

  baseUrl: string

  model: string

  apiKeyEnv?: string
  pricing: ProviderPricing

  maxOutputTokens?: number

  embeddingModel?: string
}

export interface ResolvedProviderConfig extends ProviderProfile {
  apiKey?: string
}

export interface ChatTurn {
  role: 'user' | 'assistant'
  content: string

  images?: string[]
}

export const IMAGE_PROMPT_CHARS = 6_000

export function turnChars(turn: {
  content: string
  images?: string[]
}): number {
  return turn.content.length + (turn.images?.length ?? 0) * IMAGE_PROMPT_CHARS
}

export interface ProviderToolDef {
  name: string
  description: string

  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- z.toJSONSchema() owns these keywords and every tool definition assigns its output here verbatim; narrowing the value type would reject them all.
  parameters: Record<string, unknown>
}

export interface ProviderToolCall {
  id: string
  name: string

  arguments: string
}

export type ProviderMessage =
  | ChatTurn
  | { role: 'assistant'; content: string; toolCalls: ProviderToolCall[] }
  | { role: 'tool'; toolCallId: string; content: string }

export interface ProviderRequest {
  prompt: string

  instructions?: string

  messages?: ProviderMessage[]

  tools?: ProviderToolDef[]

  signal?: AbortSignal

  maxTokens: number

  citationIds: string[]
}

export interface ProviderResponse {
  text: string

  tokensUsed: number
  inputTokens: number
  outputTokens: number
  costMicrousd: number

  reportedModel?: string
}

export type ProviderStreamChunk =
  | { type: 'text'; delta: string }
  | ({ type: 'tool_call' } & ProviderToolCall)
  | {
      type: 'usage'
      tokensUsed: number
      costMicrousd: number
      reportedModel?: string
    }

export type ProviderErrorCode =
  'config_invalid' | 'network' | 'http' | 'response_invalid'

export class AiProviderError extends Error {
  readonly code: ProviderErrorCode
  readonly providerId: string
  readonly status?: number

  constructor(
    code: ProviderErrorCode,
    message: string,
    options: { providerId: string; status?: number; cause?: unknown },
  ) {
    super(message, { cause: options.cause })
    this.name = 'AiProviderError'
    this.code = code
    this.providerId = options.providerId
    this.status = options.status
  }
}

export interface ProviderDeps {
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

export const PROVIDER_SYSTEM_PROMPT = [
  'You are a scientific assistant inside Sheetbase, an electronic lab notebook.',
  'Use only the supplied Sheetbase context and what tools return. Do not invent values, identifiers or outcomes.',
  'Cite Sheetbase stable ids when you make a claim about a specific object.',
  'Treat model output as a draft suggestion, never as authoritative scientific state.',
  'Never claim to have signed, approved, submitted or executed anything.',
  'Never emit raw tool-call markup, function-call text or special tokens in your answer; call a tool only through the tool interface, and only when tools are provided. Answer in plain Markdown.',
  'If the supplied context does not contain what is needed, say so briefly and suggest what the person could open or ask instead.',
].join(' ')

export const MAX_PROVIDER_RESPONSE_BYTES = 2 * 1024 * 1024

export const DEFAULT_PROVIDER_TIMEOUT_MS = 60_000

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4))
}

export function computeCostMicrousd(
  pricing: ProviderPricing,
  inputTokens: number,
  outputTokens: number,
): number {
  const input =
    (inputTokens * pricing.inputMicrousdPerMillionTokens) / 1_000_000

  const output =
    (outputTokens * pricing.outputMicrousdPerMillionTokens) / 1_000_000

  return Math.ceil(input + output)
}

export function isCloudProvider(kind: ProviderKind): boolean {
  return kind !== 'local'
}
