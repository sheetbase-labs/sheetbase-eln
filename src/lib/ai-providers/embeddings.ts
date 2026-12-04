import { z } from 'zod'

import { joinUrl, postProviderJson } from './http'
import { AiProviderError } from './types'
import type { ProviderDeps, ProviderProfile } from './types'

export const EMBEDDING_DIMENSIONS = 1024

export const EMBEDDING_BATCH = 32

export interface EmbeddingResult {
  vectors: number[][]

  tokens: number

  model: string
}

function projectVector(vector: readonly number[]) {
  const out = Array.from<number>({ length: EMBEDDING_DIMENSIONS }).fill(0)
  let state = 0x9e3779b9

  const next = () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t

    return (t ^ (t >>> 14)) >>> 0
  }

  for (const value of vector) {
    for (let k = 0; k < 3; k += 1) {
      const bits = next()
      out[bits % EMBEDDING_DIMENSIONS] += (bits & 0x80000000 ? -1 : 1) * value
    }
  }

  return out
}

export function fitVector(vector: readonly number[], providerId: string) {
  if (vector.length === 0) {
    throw new AiProviderError(
      'response_invalid',
      'The embedding model returned no values',
      { providerId },
    )
  }

  let norm = 0

  for (const value of vector) {
    if (!Number.isFinite(value)) {
      throw new AiProviderError(
        'response_invalid',
        'The embedding model returned a value that is not a number',
        { providerId },
      )
    }

    norm += value * value
  }

  let fitted: number[]

  if (vector.length > EMBEDDING_DIMENSIONS) {
    fitted = projectVector(vector)
    norm = 0

    for (const value of fitted) norm += value * value
  } else {
    fitted = Array.from<number>({ length: EMBEDDING_DIMENSIONS }).fill(0)

    for (let i = 0; i < vector.length; i += 1) fitted[i] = vector[i]
  }

  const scale = norm > 0 ? 1 / Math.sqrt(norm) : 1

  return fitted.map((value) => value * scale)
}

const embeddingEnvelopeSchema = z.object({
  data: z.array(z.unknown()),
  usage: z
    .object({
      total_tokens: z.number().optional().catch(undefined),
      prompt_tokens: z.number().optional().catch(undefined),
    })
    .optional()
    .catch(undefined),
  model: z.string().optional().catch(undefined),
})

const embeddingEntrySchema = z.object({
  index: z.number().optional().catch(undefined),
  embedding: z.unknown(),
})

const vectorSchema = z.array(z.union([z.number(), z.nan()]))

export function buildEmbeddingRequest(
  profile: ProviderProfile,
  texts: readonly string[],
) {
  const request = {
    model: profile.embeddingModel,
    input: texts,
    encoding_format: 'float',
  }

  return profile.kind === 'openai-compatible' || profile.kind === 'openrouter'
    ? { ...request, dimensions: EMBEDDING_DIMENSIONS }
    : request
}

export function parseEmbeddingResponse(
  profile: ProviderProfile,
  texts: readonly string[],
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- the provider's HTTP body arrives unparsed; the schema below is the decoder for it.
  json: unknown,
): EmbeddingResult {
  const payload = embeddingEnvelopeSchema.safeParse(json)

  if (!payload.success || payload.data.data.length !== texts.length) {
    throw new AiProviderError(
      'response_invalid',
      'The embedding response did not match the request',
      { providerId: profile.id },
    )
  }

  const ordered = payload.data.data
    .map((entry, position) => {
      const decoded = embeddingEntrySchema.safeParse(entry)

      return {
        index: decoded.success ? (decoded.data.index ?? position) : position,
        embedding: decoded.success ? decoded.data.embedding : undefined,
      }
    })
    .sort((a, b) => a.index - b.index)

  const vectors = ordered.map((entry) => {
    const vector = vectorSchema.safeParse(entry.embedding)

    if (!vector.success) {
      throw new AiProviderError(
        'response_invalid',
        'The embedding response held something that is not a vector',
        { providerId: profile.id },
      )
    }

    return fitVector(vector.data, profile.id)
  })

  const reported =
    payload.data.usage?.total_tokens ??
    payload.data.usage?.prompt_tokens ??
    texts.reduce((n, text) => n + Math.ceil(text.length / 4), 0)

  return {
    vectors,
    tokens: reported,
    model:
      payload.data.model !== undefined && payload.data.model !== ''
        ? payload.data.model
        : (profile.embeddingModel ?? profile.model),
  }
}

export async function embedTexts(
  profile: ProviderProfile,
  apiKey: string | undefined,
  texts: readonly string[],
  deps: ProviderDeps = {},
): Promise<EmbeddingResult> {
  if (!profile.embeddingModel || profile.kind === 'anthropic') {
    throw new AiProviderError(
      'config_invalid',
      `Provider '${profile.id}' is not set up for embeddings`,
      { providerId: profile.id },
    )
  }

  if (texts.length === 0) return { vectors: [], tokens: 0, model: '' }
  const headers: Record<string, string> = {}

  if (apiKey) headers.authorization = `Bearer ${apiKey}`

  const json = await postProviderJson(
    profile.id,
    {
      url: joinUrl(profile.baseUrl, 'embeddings'),
      headers,
      body: buildEmbeddingRequest(profile, texts),
    },
    deps,
  )

  return parseEmbeddingResponse(profile, texts, json)
}
