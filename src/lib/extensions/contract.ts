import { hasCapability } from '../capability'
import type { Capability } from '../capability'
import type { ExtensionManifest } from './manifest'

export function effectiveExtensionCapabilities(
  manifest: Pick<ExtensionManifest, 'capabilities'>,
  role: string | null | undefined,
): Capability[] {
  if (!role) return []

  return manifest.capabilities.filter((capability) =>
    hasCapability(role, capability),
  )
}

export interface ExtensionAuditIdentity {
  extension_id: string
  extension_key: string
  extension_manifest: string
  extension_version: string
}

export function extensionAuditIdentity(input: {
  extensionId: string
  extensionKey: string
  manifest: Pick<ExtensionManifest, 'id' | 'version'>
}): ExtensionAuditIdentity {
  return {
    extension_id: input.extensionId,
    extension_key: input.extensionKey,
    extension_manifest: input.manifest.id,
    extension_version: input.manifest.version,
  }
}
