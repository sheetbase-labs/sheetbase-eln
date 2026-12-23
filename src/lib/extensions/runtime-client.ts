import { z } from 'zod'

import type {
  PluginLimitOverrides,
  PluginLimits,
  PluginRuntimeInfo,
} from './runtime-config'

export const pluginRuntimeQueryKey = ['plugins', 'runtime'] as const

const pluginLimitsSchema = z.object({
  timeoutSeconds: z.number(),
  memoryMb: z.number(),
  cpus: z.number(),
  processes: z.number(),
  scratchMb: z.number(),
  dataMb: z.number(),
  rows: z.number(),
  callsPerMinute: z.number().nullable(),
}) satisfies z.ZodType<PluginLimits>

const pluginLimitOverridesSchema = z.object({
  timeoutSeconds: z.number().optional(),
  memoryMb: z.number().optional(),
  cpus: z.number().optional(),
  processes: z.number().optional(),
  scratchMb: z.number().optional(),
  dataMb: z.number().optional(),
  rows: z.number().optional(),
  callsPerMinute: z.number().nullable().optional(),
}) satisfies z.ZodType<PluginLimitOverrides>

const pluginRuntimeInfoSchema = z.object({
  extensionId: z.string(),
  requirements: z.array(z.string()),
  network: z.array(z.string()),
  overrides: pluginLimitOverridesSchema,
  limits: pluginLimitsSchema,
  environment: z.object({
    state: z.enum(['none', 'building', 'ready', 'failed', 'unavailable']),
    error: z.string().nullable(),
    packages: z.record(z.string(), z.string()).nullable(),
  }),
  remote: z.object({ url: z.string(), allowPrivate: z.boolean() }).nullable(),
}) satisfies z.ZodType<PluginRuntimeInfo>

const runtimeAnswerSchema = z.object({
  remoteSecret: z.string().optional(),
  runtime: z
    .union([pluginRuntimeInfoSchema, z.array(pluginRuntimeInfoSchema)])
    .optional(),
  error: z.object({ message: z.string().optional() }).optional(),
})

async function answer(response: Response): Promise<PluginRuntimeInfo[]> {
  const body = runtimeAnswerSchema.safeParse(
    await response.json().catch(() => null),
  )

  const runtime = body.success ? body.data.runtime : undefined

  if (!response.ok || !runtime)
    throw new Error(
      (body.success ? body.data.error?.message : undefined) ??
        'The plugin settings could not be read.',
    )

  return Array.isArray(runtime) ? runtime : [runtime]
}

export async function listPluginRuntime(): Promise<PluginRuntimeInfo[]> {
  return answer(await fetch('/api/plugins/runtime', { cache: 'no-store' }))
}

type PluginRuntimeRequest =
  | { action: 'set-limits'; extensionId: string; limits: PluginLimitOverrides }
  | { action: 'reinstall-packages'; extensionId: string }
  | { action: 'set-remote-private'; extensionId: string; allow: boolean }
  | { action: 'rotate-remote-secret'; extensionId: string }

function post(body: PluginRuntimeRequest) {
  return fetch('/api/plugins/runtime', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export async function setPluginLimits(
  extensionId: string,
  limits: PluginLimitOverrides,
): Promise<PluginRuntimeInfo> {
  const [info] = await answer(
    await post({ action: 'set-limits', extensionId, limits }),
  )

  return info
}

export async function reinstallPluginPackages(
  extensionId: string,
): Promise<PluginRuntimeInfo> {
  const [info] = await answer(
    await post({ action: 'reinstall-packages', extensionId }),
  )

  return info
}

export async function setRemotePrivate(
  extensionId: string,
  allow: boolean,
): Promise<PluginRuntimeInfo> {
  const [info] = await answer(
    await post({ action: 'set-remote-private', extensionId, allow }),
  )

  return info
}

/** A new signing key. The answer carries it once; it cannot be read again. */
export async function rotateRemoteSecret(
  extensionId: string,
): Promise<{ info: PluginRuntimeInfo; secret: string }> {
  const response = await post({ action: 'rotate-remote-secret', extensionId })

  const body = runtimeAnswerSchema.safeParse(
    await response
      .clone()
      .json()
      .catch(() => null),
  )

  const [info] = await answer(response)

  if (!body.success || !body.data.remoteSecret)
    throw new Error('The new signing key was not returned.')

  return { info, secret: body.data.remoteSecret }
}
