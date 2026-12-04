import { z } from 'zod'

import type { DataClient } from '../data-client'
import { CAPABILITIES } from '../capability'
import type { Capability } from '../capability'
import {
  effectiveExtensionCapabilities,
  extensionAuditIdentity,
} from './contract'
import type { ExtensionAuditIdentity } from './contract'
import { parseExtensionManifest } from './manifest'
import type { ExtensionManifest } from './manifest'
import { isRecord } from './points'

export const EXTENSION_UI_POINTS = [
  'object-actions',
  'panels',
  'commands',
] as const

export type ExtensionUiPoint = (typeof EXTENSION_UI_POINTS)[number]

export interface ExtensionInstallLike {
  id: string
  key: string
  status: string
  manifest: unknown
}

export interface ResolvedExtensionContribution {
  extensionId: string
  extensionKey: string
  manifestId: string
  manifestVersion: string
  point: ExtensionUiPoint

  id: string
  title: string

  requiredCapability: Capability | null

  key: string
}

export interface ResolvedExtensionPoints {
  objectActions: ResolvedExtensionContribution[]
  panels: ResolvedExtensionContribution[]
  commands: ResolvedExtensionContribution[]
}

const EMPTY_POINTS: ResolvedExtensionPoints = {
  objectActions: [],
  panels: [],
  commands: [],
}

function readCapabilityHint(
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- This decodes the raw legacy capability extra after the manifest's public declarations were parsed. Raw list/identity checks and the capability enum below reject unknown authority; registry.test.ts covers undeclared/malformed hints.
  rawManifest: unknown,
  point: ExtensionUiPoint,
  declarationId: string,
  declared: ReadonlySet<string>,
) {
  if (!isRecord(rawManifest)) return { hint: null, rejected: false }
  const contributions = rawManifest.contributions

  if (!isRecord(contributions)) return { hint: null, rejected: false }
  const list = z.array(z.unknown()).safeParse(contributions[point])

  if (!list.success) return { hint: null, rejected: false }

  const raw = list.data.find(
    (entry) => isRecord(entry) && entry.id === declarationId,
  )

  const hint = isRecord(raw) ? raw.capability : undefined

  if (hint === undefined) return { hint: null, rejected: false }

  const parsed = z.enum(CAPABILITIES).safeParse(hint)

  if (!parsed.success || !declared.has(parsed.data)) {
    return { hint: null, rejected: true }
  }

  return { hint: parsed.data, rejected: false }
}

export function resolveExtensionContributions(
  installs: readonly ExtensionInstallLike[],
  role: string | null | undefined,
): ResolvedExtensionPoints {
  if (!role) return { ...EMPTY_POINTS }
  const objectActions: ResolvedExtensionContribution[] = []
  const panels: ResolvedExtensionContribution[] = []
  const commands: ResolvedExtensionContribution[] = []

  const buckets: Record<ExtensionUiPoint, ResolvedExtensionContribution[]> = {
    'object-actions': objectActions,
    panels,
    commands,
  }

  for (const install of installs) {
    if (install.status !== 'enabled') continue
    let manifest: ExtensionManifest

    try {
      manifest = parseExtensionManifest(install.manifest)
    } catch {
      continue
    }

    const granted = new Set<Capability>(
      effectiveExtensionCapabilities(manifest, role),
    )

    const declared = new Set<string>(manifest.capabilities)
    const points: ExtensionUiPoint[] = ['object-actions', 'panels', 'commands']

    for (const point of points) {
      const declarations = manifest.contributions[point] ?? []

      for (const declaration of declarations) {
        const { hint, rejected } = readCapabilityHint(
          install.manifest,
          point,
          declaration.id,
          declared,
        )

        if (rejected) continue

        if (hint !== null && !granted.has(hint)) continue
        buckets[point].push({
          extensionId: install.id,
          extensionKey: install.key,
          manifestId: manifest.id,
          manifestVersion: manifest.version,
          point,
          id: declaration.id,
          title: declaration.title,
          requiredCapability: hint,
          key: `${install.key}:${point}:${declaration.id}`,
        })
      }
    }
  }

  const byKey = (
    a: ResolvedExtensionContribution,
    b: ResolvedExtensionContribution,
  ) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)

  objectActions.sort(byKey)
  panels.sort(byKey)
  commands.sort(byKey)

  return { objectActions, panels, commands }
}

export function extensionInvocationAudit(
  contribution: Pick<
    ResolvedExtensionContribution,
    'extensionId' | 'extensionKey' | 'manifestId' | 'manifestVersion'
  >,
): ExtensionAuditIdentity {
  return extensionAuditIdentity({
    extensionId: contribution.extensionId,
    extensionKey: contribution.extensionKey,
    manifest: {
      id: contribution.manifestId,
      version: contribution.manifestVersion,
    },
  })
}

export interface ExtensionInvocationResult<T> {
  result: T
  audit: ExtensionAuditIdentity
}

export async function invokeExtensionContribution<T>(
  client: DataClient,
  workspaceId: string,
  contribution: ResolvedExtensionContribution,
  operation: () => Promise<T>,
): Promise<ExtensionInvocationResult<T>> {
  if (contribution.requiredCapability !== null) {
    await client.rpc('assert_extension_capability', {
      p_workspace_id: workspaceId,
      p_extension_id: contribution.extensionId,
      p_capability: contribution.requiredCapability,
    })
  }

  const result = await operation()

  return { result, audit: extensionInvocationAudit(contribution) }
}

export function describeExtensionInvocationError(cause: unknown): string {
  const message = cause instanceof Error ? cause.message : String(cause)

  if (/not enabled/i.test(message)) {
    return 'That extension is no longer enabled in this workspace.'
  }

  if (/capability required/i.test(message)) {
    return 'You do not have permission to run that extension action.'
  }

  if (/extension not found/i.test(message)) {
    return 'That extension is no longer installed in this workspace.'
  }

  return message
}
