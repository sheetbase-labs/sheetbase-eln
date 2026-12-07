import { z } from 'zod'

import {
  AiProviderError,
  DEFAULT_PROVIDER_TIMEOUT_MS,
  MAX_PROVIDER_RESPONSE_BYTES,
} from './types'
import type { ProviderDeps } from './types'

export type ProviderJson = z.core.util.JSONType

const providerJsonSchema = z.json()
const providerRecordSchema = z.record(z.string(), providerJsonSchema)
const finiteNumberSchema = z.number().finite()
const stringSchema = z.string()

const errorBodySchema = z.looseObject({
  error: z.union([
    z.string(),
    z.looseObject({ message: z.string().optional() }),
  ]),
})

/** The provider's own words for a failed call, short enough to log. */
export async function readErrorDetail(response: Response): Promise<string> {
  try {
    const body = (await response.text()).slice(0, 2000)
    const decoded = errorBodySchema.safeParse(JSON.parse(body))

    if (!decoded.success) return body.slice(0, 200)

    const { error } = decoded.data

    return (typeof error === 'string' ? error : (error.message ?? '')).slice(
      0,
      200,
    )
  } catch {
    return ''
  }
}

export type ProviderRecord = Record<string, ProviderJson>

export interface JsonRequest {
  url: string
  headers: Record<string, string>
  body: object
}

export async function postProviderJson(
  providerId: string,
  request: JsonRequest,
  deps: ProviderDeps = {},
): Promise<ProviderJson> {
  const fetchImpl = deps.fetchImpl ?? fetch
  const timeoutMs = deps.timeoutMs ?? DEFAULT_PROVIDER_TIMEOUT_MS
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  let response: Response

  try {
    response = await fetchImpl(request.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        ...request.headers,
      },
      body: JSON.stringify(request.body),
      redirect: 'error',
      cache: 'no-store',
      signal: controller.signal,
    })
  } catch (cause) {
    const aborted =
      cause instanceof Error &&
      (cause.name === 'AbortError' || cause.name === 'TimeoutError')

    throw new AiProviderError(
      'network',
      aborted ? 'Provider request timed out' : 'Provider request failed',
      { providerId, cause },
    )
  } finally {
    clearTimeout(timer)
  }

  if (!response.ok) {
    const detail = await readErrorDetail(response)

    throw new AiProviderError('http', 'Provider returned an error status', {
      providerId,
      status: response.status,
      detail,
    })
  }

  let text: string

  try {
    text = await response.text()
  } catch (cause) {
    throw new AiProviderError(
      'network',
      'Provider response could not be read',
      {
        providerId,
        cause,
      },
    )
  }

  if (new TextEncoder().encode(text).length > MAX_PROVIDER_RESPONSE_BYTES) {
    throw new AiProviderError(
      'response_invalid',
      'Provider response exceeded the size limit',
      { providerId },
    )
  }

  let body: ProviderJson

  try {
    body = providerJsonSchema.parse(JSON.parse(text))
  } catch (cause) {
    throw new AiProviderError(
      'response_invalid',
      'Provider response was not valid JSON',
      { providerId, cause },
    )
  }

  return body
}

export async function* postProviderSse(
  providerId: string,
  request: JsonRequest,
  deps: ProviderDeps = {},
  signal?: AbortSignal,
): AsyncGenerator<string, void, void> {
  const fetchImpl = deps.fetchImpl ?? fetch
  const timeoutMs = deps.timeoutMs ?? DEFAULT_PROVIDER_TIMEOUT_MS
  const controller = new AbortController()
  const onAbort = () => controller.abort()
  signal?.addEventListener('abort', onAbort, { once: true })
  let idle: ReturnType<typeof setTimeout> | undefined

  const arm = () => {
    clearTimeout(idle)
    idle = setTimeout(() => controller.abort(), timeoutMs)
  }

  arm()

  try {
    let response: Response

    try {
      response = await fetchImpl(request.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'text/event-stream',
          ...request.headers,
        },
        body: JSON.stringify(request.body),
        redirect: 'error',
        cache: 'no-store',
        signal: controller.signal,
      })
    } catch (cause) {
      throw new AiProviderError('network', 'Provider request failed', {
        providerId,
        cause,
      })
    }

    if (!response.ok || !response.body) {
      const detail = response.ok ? '' : await readErrorDetail(response)

      await response.body?.cancel().catch(() => undefined)
      throw new AiProviderError('http', 'Provider returned an error status', {
        providerId,
        status: response.status,
        detail,
      })
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let total = 0

    for (;;) {
      let step: ReadableStreamReadResult<Uint8Array>

      try {
        step = await reader.read()
      } catch (cause) {
        if (signal?.aborted) return
        throw new AiProviderError(
          'network',
          'Provider response could not be read',
          { providerId, cause },
        )
      }

      arm()

      if (step.done) break
      total += step.value.byteLength

      if (total > MAX_PROVIDER_RESPONSE_BYTES) {
        await reader.cancel().catch(() => undefined)
        throw new AiProviderError(
          'response_invalid',
          'Provider response exceeded the size limit',
          { providerId },
        )
      }

      buffer += decoder.decode(step.value, { stream: true })
      let newline = buffer.indexOf('\n')

      while (newline !== -1) {
        const line = buffer.slice(0, newline).replace(/\r$/, '')
        buffer = buffer.slice(newline + 1)

        if (line.startsWith('data:')) yield line.slice(5).trim()
        newline = buffer.indexOf('\n')
      }
    }

    const tail = buffer.trim()

    if (tail.startsWith('data:')) yield tail.slice(5).trim()
  } finally {
    clearTimeout(idle)
    signal?.removeEventListener('abort', onAbort)
  }
}

export function joinUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`
}

export function asRecord<Value>(value: Value): ProviderRecord | null {
  const parsed = providerRecordSchema.safeParse(value)

  return parsed.success ? parsed.data : null
}

export function readNumber(
  record: ProviderRecord | null,
  key: string,
): number | null {
  const parsed = finiteNumberSchema.safeParse(record?.[key])

  return parsed.success ? parsed.data : null
}

export function readString(
  record: ProviderRecord | null,
  key: string,
): string | null {
  const parsed = stringSchema.safeParse(record?.[key])

  return parsed.success ? parsed.data : null
}

export function readNested(
  record: ProviderRecord | null,
  key: string,
): ProviderRecord | null {
  return asRecord(record?.[key])
}
