import { z } from 'zod'

import {
  EXTENSION_ENTRY_RE,
  EXTENSION_ID_RE,
  MAX_EXTENSION_DECLARATIONS,
} from './points'
import type { ExtensionRunner, ExtensionValue } from './points'

/**
 * More places a plugin can add to: buttons on a record page, actions on a
 * notebook block, slash commands in the notebook, and notes for the assistant.
 * Three run a Python function and answer the way a row action does (a notice, a
 * view, a download); slash commands may also give back text to put in the
 * notebook. Knowledge is plain text and never runs anything.
 */
export const EXTENSION_PLACE_POINTS = [
  'record-actions',
  'block-actions',
  'slash-commands',
  'assistant-knowledge',
] as const

export type ExtensionPlacePoint = (typeof EXTENSION_PLACE_POINTS)[number]

export function isPlacePoint(value: string): value is ExtensionPlacePoint {
  return z.enum(EXTENSION_PLACE_POINTS).safeParse(value).success
}

export const MAX_KNOWLEDGE_CHARS = 4000
export const MAX_KNOWLEDGE_ITEMS = 12
export const MAX_SLASH_KEYWORDS = 8
export const MAX_PLACE_KINDS = 25

const ICON_RE = /^[a-z][a-z0-9-]{0,39}$/
const KIND_RE = /^[a-z][a-z0-9_-]{0,63}$/
export const EXTENSION_BLOCK_TYPE_RE = /^[a-z][a-z0-9_:/-]{0,80}$/
const KEYWORD_RE = /^[a-z0-9][a-z0-9 -]{0,29}$/

interface PlaceBase {
  id: string
  title: string
  description: string
}

export interface ExtensionRecordActionDeclaration extends PlaceBase {
  /** Record kinds (built-in or model keys) it shows on; every record when left out. */
  kinds?: string[]
  icon?: string
  runner: ExtensionRunner
}

export interface ExtensionBlockActionDeclaration extends PlaceBase {
  /** Block types it shows on, such as `rich_text`; every block when left out. */
  blocks?: string[]
  icon?: string
  runner: ExtensionRunner
}

export interface ExtensionSlashCommandDeclaration extends PlaceBase {
  keywords?: string[]
  icon?: string
  runner: ExtensionRunner
}

export interface ExtensionKnowledgeDeclaration extends PlaceBase {
  /** What the assistant is told. Advice and facts only; it never grants a permission. */
  text: string
  /** Record kinds it matters for; told for every conversation when left out. */
  kinds?: string[]
}

export interface ExtensionPlaceContributions {
  'record-actions'?: ExtensionRecordActionDeclaration[]
  'block-actions'?: ExtensionBlockActionDeclaration[]
  'slash-commands'?: ExtensionSlashCommandDeclaration[]
  'assistant-knowledge'?: ExtensionKnowledgeDeclaration[]
}

const runnerSchema = z.strictObject({
  kind: z.literal('python'),
  entry: z.string().regex(EXTENSION_ENTRY_RE),
})

const identity = {
  id: z.string().regex(EXTENSION_ID_RE),
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(600),
  icon: z.string().regex(ICON_RE).optional(),
}

const kinds = z
  .array(z.string().regex(KIND_RE))
  .min(1)
  .max(MAX_PLACE_KINDS)
  .transform((items) => [...new Set(items)])
  .optional()

const PLACE_SCHEMAS = {
  'record-actions': z.strictObject({
    ...identity,
    kinds,
    runner: runnerSchema,
  }),
  'block-actions': z.strictObject({
    ...identity,
    blocks: z
      .array(z.string().regex(EXTENSION_BLOCK_TYPE_RE))
      .min(1)
      .max(MAX_PLACE_KINDS)
      .transform((items) => [...new Set(items)])
      .optional(),
    runner: runnerSchema,
  }),
  'slash-commands': z.strictObject({
    ...identity,
    keywords: z
      .array(z.string().regex(KEYWORD_RE))
      .min(1)
      .max(MAX_SLASH_KEYWORDS)
      .transform((items) => [...new Set(items)])
      .optional(),
    runner: runnerSchema,
  }),
  'assistant-knowledge': z.strictObject({
    id: identity.id,
    title: identity.title,
    description: identity.description,
    text: z.string().trim().min(1).max(MAX_KNOWLEDGE_CHARS),
    kinds,
  }),
} as const

const PROBLEMS = new Map([
  ['id', 'ids must match ^[a-z][a-z0-9-]{0,48}$'],
  ['title', 'title must be 1-120 characters'],
  ['description', 'description must be 1-600 characters'],
  ['icon', 'icon must be an icon name such as flask'],
  ['runner', 'needs a python runner whose entry looks like module:function'],
  ['kinds', 'kinds is a list of 1-25 record kinds or model keys'],
  ['blocks', 'blocks is a list of 1-25 block types, such as rich_text'],
  ['keywords', 'keywords is a list of 1-8 short lowercase words'],
  [
    'text',
    `text must be 1-${MAX_KNOWLEDGE_CHARS} characters of advice or facts`,
  ],
])

/** Reads one place's list; the stored shape names a function `runner`. */
export function parsePlacePoint<P extends ExtensionPlacePoint>(
  point: P,
  value: ExtensionValue,
  errors: string[],
): Array<NonNullable<ExtensionPlaceContributions[P]>[number]> | null {
  const list = z
    .array(z.unknown())
    .max(MAX_EXTENSION_DECLARATIONS)
    .safeParse(value)

  if (!list.success) {
    errors.push(
      `contributions.${point} must be a list of at most ${MAX_EXTENSION_DECLARATIONS}`,
    )

    return null
  }

  const limit = point === 'assistant-knowledge' ? MAX_KNOWLEDGE_ITEMS : null

  if (limit !== null && list.data.length > limit) {
    errors.push(`contributions.${point} has at most ${limit} entries`)

    return null
  }

  const seen = new Set<string>()
  const out: unknown[] = []

  for (const raw of list.data) {
    const named = z.object({ id: z.unknown() }).safeParse(raw)

    const id = named.success
      ? z.string().regex(EXTENSION_ID_RE).safeParse(named.data.id)
      : null

    if (!id?.success) {
      errors.push(
        `contributions.${point} entry ids must match ${PROBLEMS.get('id')}`,
      )

      return null
    }

    if (seen.has(id.data)) {
      errors.push(`contributions.${point} has a duplicate id: ${id.data}`)

      return null
    }

    seen.add(id.data)
    const parsed = PLACE_SCHEMAS[point].safeParse(raw)

    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      const key = String(issue.path[0])

      const problem =
        issue.code === 'unrecognized_keys'
          ? `has an unknown setting: ${issue.keys[0]}`
          : (PROBLEMS.get(key) ?? 'is not valid')

      errors.push(`contributions.${point}.${id.data} ${problem}`)

      return null
    }

    out.push(parsed.data)
  }

  // SAFETY: each entry was parsed by this point's own schema above.
  return out as Array<NonNullable<ExtensionPlaceContributions[P]>[number]>
}

/** True when a record action, block action or knowledge note applies here. */
export function appliesTo(
  scope: readonly string[] | undefined,
  value: string,
): boolean {
  return !scope || scope.includes(value)
}
