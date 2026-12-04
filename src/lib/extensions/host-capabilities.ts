import { z } from 'zod'

import type { Scope } from '../api-credential-scopes'

export interface HostCapability {
  scope: Scope

  write: boolean

  summary: string
}

export const HOST_CAPABILITIES = {
  'blocks.list': {
    scope: 'projects:read',
    write: false,
    summary: 'Read the other blocks in this notebook.',
  },
  'blocks.insertBelow': {
    scope: 'projects:write',
    write: true,
    summary: 'Add a block to the notebook, below this one.',
  },
  'files.list': {
    scope: 'files:read',
    write: false,
    summary: 'List the files linked to this record.',
  },
  'files.read': {
    scope: 'files:read',
    write: false,
    summary: 'Read a file in the workspace.',
  },
  'registry.models': {
    scope: 'models:read',
    write: false,
    summary: 'List the registries.',
  },
  'registry.findDuplicates': {
    scope: 'models:read',
    write: false,
    summary: 'Look for an entry that is already in a registry.',
  },
  'registry.create': {
    scope: 'projects:write',
    write: true,
    summary: 'Add an entry to a registry.',
  },
} as const satisfies Record<string, HostCapability>

export type HostCapabilityName = keyof typeof HOST_CAPABILITIES

export function isHostCapability(name: unknown): name is HostCapabilityName {
  return z
    .string()
    .refine((value) => Object.hasOwn(HOST_CAPABILITIES, value))
    .safeParse(name).success
}

export function hostCapabilitiesFor(
  scopes: readonly string[],
): HostCapabilityName[] {
  const names: HostCapabilityName[] = []
  const granted = new Set(scopes)

  for (const name of Object.keys(HOST_CAPABILITIES)) {
    if (isHostCapability(name) && granted.has(HOST_CAPABILITIES[name].scope))
      names.push(name)
  }

  return names
}
