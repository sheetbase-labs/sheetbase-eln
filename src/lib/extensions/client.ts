import type { DataClient } from '../data-client'
import { pipelineJsonValueSchema } from '../pipelines/types'
import type { ExtensionManifest } from './manifest'

export type ExtensionStatus = 'installed' | 'enabled' | 'disabled'

export interface ExtensionWire {
  id: string
  workspace_id: string
  key: string
  name: string
  version: string
  source: string
  manifest: ExtensionManifest
  status: ExtensionStatus

  disabled_points: string[]
  credential_id: string | null
  created_at: string
  updated_at: string
}

export interface InstallExtensionInput {
  workspaceId: string
  key: string
  name: string
  version: string
  source: string
  manifest: ExtensionManifest

  acknowledgeUntrusted?: boolean
}

export async function installExtension(
  client: DataClient,
  input: InstallExtensionInput,
): Promise<ExtensionWire> {
  return client.rpc('install_extension', {
    p_workspace_id: input.workspaceId,
    p_key: input.key,
    p_name: input.name,
    p_version: input.version,
    p_source: input.source,
    p_manifest: pipelineJsonValueSchema.parse(input.manifest),
    p_acknowledge_untrusted: input.acknowledgeUntrusted ?? false,
  })
}

export async function enableExtension(
  client: DataClient,
  input: { workspaceId: string; extensionId: string },
): Promise<ExtensionWire> {
  return client.rpc('enable_extension', {
    p_workspace_id: input.workspaceId,
    p_extension_id: input.extensionId,
  })
}

export async function disableExtension(
  client: DataClient,
  input: { workspaceId: string; extensionId: string },
): Promise<ExtensionWire> {
  return client.rpc('disable_extension', {
    p_workspace_id: input.workspaceId,
    p_extension_id: input.extensionId,
  })
}

export async function setExtensionPointEnabled(
  client: DataClient,
  input: {
    workspaceId: string
    extensionId: string
    point: string
    enabled: boolean
  },
): Promise<ExtensionWire> {
  return client.rpc('set_extension_point_enabled', {
    p_workspace_id: input.workspaceId,
    p_extension_id: input.extensionId,
    p_point: input.point,
    p_enabled: input.enabled,
  })
}

export interface UpdateExtensionInput {
  workspaceId: string
  extensionId: string
  name: string
  version: string
  source: string
  manifest: ExtensionManifest
  acknowledgeUntrusted?: boolean
}

export async function updateExtension(
  client: DataClient,
  input: UpdateExtensionInput,
): Promise<ExtensionWire> {
  return client.rpc('update_extension', {
    p_workspace_id: input.workspaceId,
    p_extension_id: input.extensionId,
    p_name: input.name,
    p_version: input.version,
    p_source: input.source,
    p_manifest: pipelineJsonValueSchema.parse(input.manifest),
    p_acknowledge_untrusted: input.acknowledgeUntrusted ?? false,
  })
}

export async function removeExtension(
  client: DataClient,
  input: { workspaceId: string; extensionId: string },
): Promise<void> {
  await client.rpc('remove_extension', {
    p_workspace_id: input.workspaceId,
    p_extension_id: input.extensionId,
  })
}

const EXTENSION_FIELDS =
  'id,workspace_id,key,name,version,source,manifest,status,disabled_points,credential_id,created_at,updated_at'

export async function listExtensions(
  client: DataClient,
): Promise<ExtensionWire[]> {
  return client.list<ExtensionWire>(
    'extensions',
    `?select=${EXTENSION_FIELDS}&order=name.asc`,
  )
}

export async function getExtension(
  client: DataClient,
  extensionId: string,
): Promise<ExtensionWire | undefined> {
  const rows = await client.list<ExtensionWire>(
    'extensions',
    `?select=${EXTENSION_FIELDS}&id=eq.${encodeURIComponent(extensionId)}`,
  )

  return rows[0]
}

export const extensionQueryKeys = {
  extensions: ['extensions'] as const,
  extension: (id: string) => ['extensions', id] as const,
}

export function describeExtensionsError(cause: unknown): string {
  const message = cause instanceof Error ? cause.message : 'The request failed.'

  if (/capability required/i.test(message)) {
    return 'You do not have permission to manage extensions in this workspace.'
  }

  if (/untrusted extension source|acknowledgement/i.test(message)) {
    return 'That source is untrusted. Acknowledge the source explicitly to install or update from it.'
  }

  if (/extension not found/i.test(message)) {
    return 'That extension is no longer installed in this workspace.'
  }

  if (/extension key|invalid extension/i.test(message)) {
    return 'Choose a different lowercase key for this workspace.'
  }

  if (
    /unknown contribution point|unknown capability|unknown scope|unknown event subscription/i.test(
      message,
    )
  ) {
    return 'The extension manifest declares something this workspace does not support.'
  }

  return message
}
