export const capabilityKeys = [] as const

export type CapabilityKey = (typeof capabilityKeys)[number]

export type Capabilities = Record<CapabilityKey, boolean>

export const noCapabilities: Capabilities = Object.fromEntries(
  capabilityKeys.map((key) => [key, false]),
)

export const capabilityRoadmap: Record<CapabilityKey, string> = {}

export function capabilitiesFromEnv(
  env: Record<string, string | undefined> = process.env,
): Capabilities {
  const enabled = new Set(
    (env.SHEETBASE_CAPABILITIES ?? '')
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean),
  )

  return Object.fromEntries(
    capabilityKeys.map((key) => [key, enabled.has(key)]),
  )
}
