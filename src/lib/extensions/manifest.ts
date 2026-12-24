import { z } from 'zod'

import { CAPABILITIES } from '../capability'
import type { Capability } from '../capability'
import { VALID_SCOPES } from '../api-credential-scopes'
import type { Scope } from '../api-credential-scopes'
import { eventNameEntry, resolveEventAlias } from '../event-names'
import { validateCompatRange } from './compat'
import { DATA_POINT_PARSERS, isDataPoint } from './data-points'
import { parsePythonDeclaration } from './runtime-config'
import type { PluginPythonDeclaration } from './runtime-config'
import { parseRemoteDeclaration } from './remote-config'
import type { PluginRemoteDeclaration } from './remote-config'
import {
  EXTENSION_RUNNER_POINTS,
  isRecord,
  parseAnalysisKinds,
  parseOperations,
} from './points'
import type { ExtensionRunnerContributions, ExtensionValue } from './points'
import {
  EXTENSION_HOOK_POINTS,
  parseBlocks,
  parseColumns,
  parseFieldTypes,
  parsePanelDetails,
  parseRowActions,
  parseTableCells,
} from './hooks'
import type {
  ExtensionHookContributions,
  ExtensionPanelDeclaration,
} from './hooks'
import { EXTENSION_PLACE_POINTS, parsePlacePoint } from './places'
import type { ExtensionPlaceContributions } from './places'
import { EXTENSION_UI_POINTS, parseUiPoint } from './ui-points'
import type { ExtensionUiContributions } from './ui-points'

export const EXTENSION_CONTRIBUTION_POINTS = [
  'object-actions',
  'panels',
  'commands',
  'event-subscriptions',
  ...EXTENSION_RUNNER_POINTS,
  ...EXTENSION_HOOK_POINTS,
  ...EXTENSION_UI_POINTS,
  ...EXTENSION_PLACE_POINTS,
] as const

export type ExtensionContributionPoint =
  (typeof EXTENSION_CONTRIBUTION_POINTS)[number]

function isContributionPoint(
  value: ExtensionValue,
): value is ExtensionContributionPoint {
  return z.enum(EXTENSION_CONTRIBUTION_POINTS).safeParse(value).success
}

export const EXTENSION_KEY_PATTERN = /^[a-z][a-z0-9-]{0,48}$/

export const EXTENSION_ID_PATTERN = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/

const SEMVER_PATTERN =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/

const SOURCE_PATTERN = /^[a-z][a-z0-9-]*:[^/][a-zA-Z0-9._/~?#%@!$&'()*+,;=-]+$/

export interface ExtensionNamedDeclaration {
  id: string
  title: string
}

export interface ExtensionEventSubscriptionDeclaration {
  eventType: string
}

export interface ExtensionContributions
  extends
    ExtensionRunnerContributions,
    ExtensionHookContributions,
    ExtensionUiContributions,
    ExtensionPlaceContributions {
  'object-actions'?: ExtensionNamedDeclaration[]
  panels?: ExtensionPanelDeclaration[]
  commands?: ExtensionNamedDeclaration[]
  'event-subscriptions'?: ExtensionEventSubscriptionDeclaration[]
}

export interface ExtensionManifest {
  id: string
  name: string
  version: string
  source: string

  compatibleWith?: string

  description?: string
  author?: string
  /** An icon from the app's set, by name (`flask`, `dna`); a puzzle piece when left out. */
  icon?: string
  capabilities: Capability[]
  scopes: Scope[]
  contributions: ExtensionContributions

  python?: PluginPythonDeclaration

  remote?: PluginRemoteDeclaration
}

export class ExtensionManifestError extends Error {
  readonly errors: string[]

  constructor(errors: string[]) {
    super(`Invalid extension manifest: ${errors.join('; ')}`)
    this.name = 'ExtensionManifestError'
    this.errors = errors
  }
}

function checkKey(value: ExtensionValue, errors: string[]): string | null {
  const parsed = z.string().regex(EXTENSION_KEY_PATTERN).safeParse(value)

  if (!parsed.success) {
    errors.push(
      'key must match ^[a-z][a-z0-9-]{0,48}$ (lowercase, leading letter)',
    )

    return null
  }

  return parsed.data
}

function checkName(value: ExtensionValue, errors: string[]): string | null {
  const parsed = z.string().trim().min(1).max(200).safeParse(value)

  if (!parsed.success) {
    errors.push('name must be 1-200 non-blank characters')

    return null
  }

  return parsed.data
}

function checkManifestId(
  value: ExtensionValue,
  errors: string[],
): string | null {
  const parsed = z.string().regex(EXTENSION_ID_PATTERN).safeParse(value)

  if (!parsed.success) {
    errors.push(
      'id must be a namespaced package identity (e.g. acme.retest-tracker)',
    )

    return null
  }

  return parsed.data
}

function checkVersion(value: ExtensionValue, errors: string[]): string | null {
  const parsed = z.string().regex(SEMVER_PATTERN).safeParse(value)

  if (!parsed.success) {
    errors.push('version must be semver (e.g. 1.2.3)')

    return null
  }

  return parsed.data
}

function checkSource(value: ExtensionValue, errors: string[]): string | null {
  const parsed = z.string().min(1).max(500).safeParse(value)

  if (!parsed.success) {
    errors.push('source must be 1-500 characters')

    return null
  }

  if (parsed.data.startsWith('https://')) return parsed.data

  if (SOURCE_PATTERN.test(parsed.data)) return parsed.data
  errors.push(
    'source must be an https: URL or a namespaced scheme:id reference',
  )

  return null
}

function checkCompatibleWith(
  value: ExtensionValue,
  errors: string[],
): string | null {
  if (value === undefined) return null

  const parsed = z.string().safeParse(value)

  if (!parsed.success) {
    errors.push('compatibleWith must be a version range string')

    return null
  }

  const before = errors.length
  const trimmed = parsed.data.trim()

  for (const problem of validateCompatRange(trimmed)) {
    errors.push(problem)
  }

  return errors.length > before ? null : trimmed
}

function checkCapabilities(
  value: ExtensionValue,
  errors: string[],
): Capability[] | null {
  const parsed = z.array(z.unknown()).safeParse(value)

  if (!parsed.success) {
    errors.push('capabilities must be an array')

    return null
  }

  const seen = new Set<Capability>()

  for (const entry of parsed.data) {
    const capability = z.enum(CAPABILITIES).safeParse(entry)

    if (!capability.success) {
      errors.push(`unknown capability: ${String(entry)}`)

      return null
    }

    seen.add(capability.data)
  }

  return [...seen]
}

function checkScopes(value: ExtensionValue, errors: string[]): Scope[] | null {
  const parsed = z.array(z.unknown()).safeParse(value)

  if (!parsed.success) {
    errors.push('scopes must be an array')

    return null
  }

  const seen = new Set<Scope>()

  for (const entry of parsed.data) {
    const scope = z.enum(VALID_SCOPES).safeParse(entry)

    if (!scope.success) {
      errors.push(`unknown scope: ${String(entry)}`)

      return null
    }

    seen.add(scope.data)
  }

  return [...seen]
}

function checkNamedList(
  point: string,

  value: ExtensionValue,
  errors: string[],
): ExtensionNamedDeclaration[] | null {
  const parsed = z.array(z.unknown()).safeParse(value)

  if (!parsed.success) {
    errors.push(`contributions.${point} must be an array`)

    return null
  }

  const seen = new Set<string>()
  const out: ExtensionNamedDeclaration[] = []

  for (const entry of parsed.data) {
    if (!isRecord(entry)) {
      errors.push(`contributions.${point} entries must be objects`)

      return null
    }

    const id = z.string().regex(EXTENSION_KEY_PATTERN).safeParse(entry.id)

    if (!id.success) {
      errors.push(
        `contributions.${point} entry ids must match ^[a-z][a-z0-9-]{0,48}$`,
      )

      return null
    }

    const title = z.string().trim().min(1).max(120).safeParse(entry.title)

    if (!title.success) {
      errors.push(
        `contributions.${point} entry titles must be 1-120 characters`,
      )

      return null
    }

    if (seen.has(id.data)) {
      errors.push(`contributions.${point} has a duplicate id: ${id.data}`)

      return null
    }

    seen.add(id.data)

    out.push({ id: id.data, title: title.data })
  }

  return out
}

function checkPanels(
  value: ExtensionValue,
  errors: string[],
): ExtensionPanelDeclaration[] | null {
  const named = checkNamedList('panels', value, errors)

  if (!named) return null
  const out: ExtensionPanelDeclaration[] = []

  for (const [index, entry] of z.array(z.unknown()).parse(value).entries()) {
    const details = parsePanelDetails(
      entry,
      `contributions.panels.${named[index].id}`,
      errors,
    )

    if (!details) return null
    out.push({ ...named[index], ...details })
  }

  return out
}

function checkEventSubscriptions(
  value: ExtensionValue,
  errors: string[],
): ExtensionEventSubscriptionDeclaration[] | null {
  const parsed = z.array(z.unknown()).safeParse(value)

  if (!parsed.success) {
    errors.push('contributions.event-subscriptions must be an array')

    return null
  }

  const seen = new Set<string>()
  const out: ExtensionEventSubscriptionDeclaration[] = []

  for (const entry of parsed.data) {
    const event = z.object({ eventType: z.string() }).safeParse(entry)

    if (!event.success) {
      errors.push('contributions.event-subscriptions entries need an eventType')

      return null
    }

    const canonical = resolveEventAlias(event.data.eventType)

    if (!eventNameEntry(canonical)) {
      errors.push(`unknown event subscription: ${event.data.eventType}`)

      return null
    }

    if (seen.has(canonical)) {
      errors.push(`duplicate event subscription: ${canonical}`)

      return null
    }

    seen.add(canonical)
    out.push({ eventType: canonical })
  }

  return out
}

function readExtensionManifest(input: ExtensionValue) {
  const errors: string[] = []

  if (!isRecord(input))
    return { value: null, errors: ['manifest must be an object'] }
  const id = checkManifestId(input.id, errors)
  const name = checkName(input.name, errors)
  const version = checkVersion(input.version, errors)
  const source = checkSource(input.source, errors)
  const compatibleWith = checkCompatibleWith(input.compatibleWith, errors)

  const description = z
    .string()
    .trim()
    .min(1)
    .max(600)
    .optional()
    .safeParse(input.description)

  const author = z
    .string()
    .trim()
    .min(1)
    .max(200)
    .optional()
    .safeParse(input.author)

  const icon = z
    .string()
    .regex(/^[a-zA-Z][a-zA-Z0-9]{0,39}$/)
    .optional()
    .safeParse(input.icon)

  if (!description.success) errors.push('description must be 1-600 characters')

  if (!author.success) errors.push('author must be 1-200 characters')

  if (!icon.success)
    errors.push('icon must be the name of an icon, such as flask')

  const python =
    input.python === undefined
      ? undefined
      : parsePythonDeclaration(input.python)

  if (python) errors.push(...python.errors)

  const remote =
    input.remote === undefined
      ? undefined
      : parseRemoteDeclaration(input.remote)

  if (remote) errors.push(...remote.errors)

  if (
    remote &&
    python &&
    (python.value.requirements.length > 0 || python.value.network.length > 0)
  )
    errors.push(
      'a plugin runs at its own address or in the sandbox: remote cannot go with python packages or hosts',
    )
  const capabilities = checkCapabilities(input.capabilities, errors)
  const scopes = checkScopes(input.scopes, errors)
  const contributions: ExtensionContributions = {}

  if (
    capabilities !== null &&
    scopes !== null &&
    capabilities.length === 0 &&
    scopes.length === 0
  ) {
    errors.push('manifest must declare at least one capability or scope')
  }

  if (input.contributions === undefined) {
    errors.push('manifest must declare a contributions object (possibly empty)')
  } else if (!isRecord(input.contributions)) {
    errors.push('contributions must be an object')
  } else {
    for (const point of Object.keys(input.contributions)) {
      if (!isContributionPoint(point)) {
        errors.push(`unknown contribution point: ${point}`)
      }
    }

    if (input.contributions['object-actions'] !== undefined) {
      const parsed = checkNamedList(
        'object-actions',
        input.contributions['object-actions'],
        errors,
      )

      if (parsed !== null) contributions['object-actions'] = parsed
    }

    if (input.contributions.panels !== undefined) {
      const parsed = checkPanels(input.contributions.panels, errors)

      if (parsed !== null) contributions.panels = parsed
    }

    if (input.contributions.commands !== undefined) {
      const parsed = checkNamedList(
        'commands',
        input.contributions.commands,
        errors,
      )

      if (parsed !== null) contributions.commands = parsed
    }

    if (input.contributions['event-subscriptions'] !== undefined) {
      const parsed = checkEventSubscriptions(
        input.contributions['event-subscriptions'],
        errors,
      )

      if (parsed !== null) contributions['event-subscriptions'] = parsed
    }

    if (input.contributions.operations !== undefined) {
      const parsed = parseOperations(input.contributions.operations, errors)

      if (parsed !== null) contributions.operations = parsed
    }

    if (input.contributions['analysis-kinds'] !== undefined) {
      const parsed = parseAnalysisKinds(
        input.contributions['analysis-kinds'],
        errors,
      )

      if (parsed !== null) contributions['analysis-kinds'] = parsed
    }

    if (input.contributions.blocks !== undefined) {
      const parsed = parseBlocks(input.contributions.blocks, errors)

      if (parsed !== null) contributions.blocks = parsed
    }

    if (input.contributions['table-cells'] !== undefined) {
      const parsed = parseTableCells(input.contributions['table-cells'], errors)

      if (parsed !== null) contributions['table-cells'] = parsed
    }

    if (input.contributions.columns !== undefined) {
      const parsed = parseColumns(input.contributions.columns, errors)

      if (parsed !== null) contributions.columns = parsed
    }

    if (input.contributions['row-actions'] !== undefined) {
      const parsed = parseRowActions(input.contributions['row-actions'], errors)

      if (parsed !== null) contributions['row-actions'] = parsed
    }

    if (input.contributions['field-types'] !== undefined) {
      const parsed = parseFieldTypes(input.contributions['field-types'], errors)

      if (parsed !== null) contributions['field-types'] = parsed
    }

    for (const point of Object.keys(input.contributions)) {
      if (isDataPoint(point)) {
        const parsed = DATA_POINT_PARSERS[point](
          input.contributions[point],
          errors,
        )

        if (parsed !== null) Object.assign(contributions, { [point]: parsed })
      }
    }

    const called = new Set<string>()

    for (const point of [
      'operations',
      'calculators',
      'pipeline-steps',
      'publishers',
    ]) {
      const entries = z.array(z.unknown()).safeParse(input.contributions[point])

      if (!entries.success) continue

      for (const entry of entries.data) {
        const identity = z.object({ id: z.string() }).safeParse(entry)

        if (!identity.success) continue

        if (called.has(identity.data.id))
          errors.push(
            `${identity.data.id} is used twice across operations, calculators, pipeline steps and publishers`,
          )
        called.add(identity.data.id)
      }
    }

    for (const point of EXTENSION_UI_POINTS) {
      if (input.contributions[point] !== undefined) {
        const parsed = parseUiPoint(point, input.contributions[point], errors)

        if (parsed !== null) Object.assign(contributions, { [point]: parsed })
      }
    }

    for (const point of EXTENSION_PLACE_POINTS) {
      if (input.contributions[point] !== undefined) {
        const parsed = parsePlacePoint(
          point,
          input.contributions[point],
          errors,
        )

        if (parsed !== null) Object.assign(contributions, { [point]: parsed })
      }
    }
  }

  if (
    errors.length > 0 ||
    id === null ||
    name === null ||
    version === null ||
    source === null ||
    capabilities === null ||
    scopes === null ||
    !description.success ||
    !author.success ||
    !icon.success
  )
    return { value: null, errors }

  const value: ExtensionManifest = {
    id,
    name,
    version,
    source,
    capabilities,
    scopes,
    contributions,
  }

  if (compatibleWith !== null) value.compatibleWith = compatibleWith

  if (description.data !== undefined) value.description = description.data

  if (author.data !== undefined) value.author = author.data

  if (icon.data !== undefined) value.icon = icon.data

  if (python?.value !== undefined) value.python = python.value

  if (remote?.value !== undefined) value.remote = remote.value

  return { value, errors }
}

export function validateExtensionManifest<Input>(input: Input): string[] {
  return readExtensionManifest(input).errors
}

export function parseExtensionManifest<Input>(input: Input): ExtensionManifest {
  const parsed = readExtensionManifest(input)

  if (parsed.value === null) throw new ExtensionManifestError(parsed.errors)

  return parsed.value
}

export function assertValidExtensionKey<Key>(key: Key): string {
  const errors: string[] = []
  const ok = checkKey(key, errors)

  if (ok === null) throw new ExtensionManifestError(errors)

  return ok
}
