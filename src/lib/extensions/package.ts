import { unzipSync } from 'fflate'
import { z } from 'zod'

import { isValidScope } from '../api-credential-scopes'
import type { Scope } from '../api-credential-scopes'
import { validateExtensionManifest } from './manifest'
import type { ExtensionManifest } from './manifest'
import { EXTENSION_ENTRY_RE, EXTENSION_PLACES, isRecord } from './points'
import { PLUGIN_UI_ENTRY_RE } from './hooks'
import { pluginLimit } from './limits'
import { parsePythonDeclaration } from './runtime-config'
import { parseRemoteDeclaration } from './remote-config'
import { checkPluginSetup, PLUGIN_SETUP_FILE } from './setup'

const MIB = 1024 * 1024

export const PLUGIN_MAX_FILES = pluginLimit('SHEETBASE_PLUGIN_MAX_FILES', 2000)

export const PLUGIN_MAX_FILE_BYTES =
  pluginLimit('SHEETBASE_PLUGIN_MAX_FILE_MB', 16) * MIB

export const PLUGIN_MAX_TOTAL_BYTES =
  pluginLimit('SHEETBASE_PLUGIN_MAX_TOTAL_MB', 64) * MIB

export const PLUGIN_MAX_ARCHIVE_BYTES =
  pluginLimit('SHEETBASE_PLUGIN_MAX_ARCHIVE_MB', 32) * MIB

const ROOT_FILES = [
  'plugin.json',
  'README.md',
  'LICENSE',
  'LICENSE.md',
  'LICENSE.txt',
  'plugin.sig',
  PLUGIN_SETUP_FILE,
]

const TOP_LEVEL = [
  'id',
  'name',
  'version',
  'description',
  'author',
  'icon',
  'compatibleWith',
  'permissions',
  'provides',
  'examples',
  '$schema',
  'python',
  'remote',
]

const PROVIDES: readonly string[] = EXTENSION_PLACES

const HOOK_POINTS: readonly string[] = [
  'blocks',
  'panels',
  'table-cells',
  'columns',
  'row-actions',
  'field-types',
  'pages',
  'settings-pages',
  'dashboard-widgets',
  'report-sections',
  'record-actions',
  'block-actions',
  'slash-commands',
  'assistant-knowledge',
]

const PROVIDES_WITHOUT_PYTHON = [
  'assistant-knowledge',
  'table-cells',
  'field-types',
  'pages',
  'settings-pages',
  'dashboard-widgets',
  'report-sections',
]

const SCOPE_RE = /^[a-z][a-z_]*:[a-z][a-z_]*$/

export const PLUGIN_UI_FILE_RE =
  /^ui\/[A-Za-z0-9._/-]+\.(html|js|mjs|css|svg|json)$/

export const PLUGIN_UI_SDK_NAME = 'sheetbase-ui.js'

type PackageInputValue =
  | z.core.util.JSONType
  | undefined
  | PackageInputValue[]
  | { [name: string]: PackageInputValue }

type PackageInputObject = { [name: string]: PackageInputValue }

/**
 * One try-it example. The older form names an `operation`; the newer one names
 * any `point` and the item's `id`, with the optional `expect`, fake `host`
 * answers and fake `responses` that `sheetbase-plugin try` uses on the
 * developer's machine. The app only stores and counts them.
 */
const EXAMPLES_MESSAGE =
  'examples must be a list of { operation, input, output? } or { point, id, input, expect? }'

export interface PluginExample {
  operation?: string
  point?: string
  id?: string
  input: PackageInputObject
  output?: PackageInputValue
  expect?: PackageInputValue
}

export interface PluginPackage {
  manifest: ExtensionManifest

  files: Record<string, string>

  sha256: string

  size: number
  examples: PluginExample[]
}

export class PluginPackageError extends Error {
  readonly errors: string[]
  constructor(errors: string[]) {
    super(`This is not a usable plugin package: ${errors.join('; ')}`)
    this.name = 'PluginPackageError'
    this.errors = errors
  }
}

const byteLength = (text: string) => new TextEncoder().encode(text).length

export function validatePluginFiles(files: Record<string, string>): string[] {
  const errors: string[] = []
  const paths = Object.keys(files)

  if (paths.length > PLUGIN_MAX_FILES)
    errors.push(`a package has at most ${PLUGIN_MAX_FILES} files`)
  let total = 0

  for (const path of paths) {
    const size = byteLength(files[path])
    total += size

    if (size > PLUGIN_MAX_FILE_BYTES)
      errors.push(
        `${path} is over ${PLUGIN_MAX_FILE_BYTES / (1024 * 1024)} MiB`,
      )
    const parts = path.split('/')

    if (
      path.startsWith('/') ||
      path.includes('\\') ||
      parts.includes('..') ||
      parts.includes('')
    )
      errors.push(`${path} is not a safe path`)
    else if (parts[0] === 'ui') {
      if (!PLUGIN_UI_FILE_RE.test(path))
        errors.push(
          `${path}: ui/ holds .html, .js, .mjs, .css, .svg and .json files only`,
        )
      else if (parts[parts.length - 1] === PLUGIN_UI_SDK_NAME)
        errors.push(
          `${path}: ${PLUGIN_UI_SDK_NAME} is provided by Sheetbase, leave it out`,
        )
      else if (
        /\.(html|css)$/.test(path) &&
        /(?:https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}/i.test(files[path])
      )
        errors.push(
          `${path} refers to a web address; a plugin UI cannot reach the network, bundle what it needs`,
        )
    } else if (parts[0] === 'python') {
      if (!path.endsWith('.py') || parts.length < 2)
        errors.push(`${path}: python/ holds .py files only`)
    } else if (!ROOT_FILES.includes(path))
      errors.push(`${path} does not belong in a plugin package`)
  }

  if (total > PLUGIN_MAX_TOTAL_BYTES)
    errors.push(
      `a package is at most ${PLUGIN_MAX_TOTAL_BYTES / (1024 * 1024)} MiB`,
    )

  if (!('plugin.json' in files)) errors.push('plugin.json is missing')

  if (PLUGIN_SETUP_FILE in files)
    errors.push(...checkPluginSetup(files[PLUGIN_SETUP_FILE]))

  return errors
}

function entryExists(
  run: PackageInputValue,
  files: Record<string, string | undefined>,
  where: string,
  errors: string[],
  remote = false,
) {
  const parsed = z.string().safeParse(run)

  if (remote) {
    if (!parsed.success || !EXTENSION_ENTRY_RE.test(parsed.data))
      errors.push(
        `${where} run must look like module:function, such as ops:viability (your address receives it as the name to run)`,
      )

    return
  }

  const match = parsed.success ? EXTENSION_ENTRY_RE.exec(parsed.data) : null

  if (!match) {
    errors.push(
      `${where} run must look like module:function, such as ops:viability`,
    )

    return
  }

  const [, module, fn] = match
  const path = module.replaceAll('.', '/')

  const source =
    files[`python/${path}.py`] ?? files[`python/${path}/__init__.py`]

  if (source === undefined) {
    errors.push(`${where} run points at ${module}, which is not in python/`)

    return
  }

  const defined = new RegExp(
    `^(?:def\\s+${fn}\\s*\\(|${fn}\\s*=|from\\s+\\S+\\s+import\\s+.*\\b${fn}\\b)`,
    'm',
  )

  if (!defined.test(source))
    errors.push(`${where} run points at ${fn}, which ${module} does not define`)
}

export function toStored(value: PackageInputValue) {
  if (!Array.isArray(value)) return value

  return value.map((entry) => {
    if (!isRecord(entry)) return entry
    const { run, parse, ...rest } = entry

    const stored = {
      ...rest,
      runner: { kind: 'python', entry: run },
    }

    if (parse !== undefined)
      return { ...stored, parse: { kind: 'python', entry: parse } }

    return stored
  })
}

const asRunner = (run: PackageInputValue) => {
  const parsed = z.string().safeParse(run)

  return parsed.success ? { kind: 'python', entry: parsed.data } : run
}

function toStoredHooks(point: string, value: PackageInputValue) {
  if (!Array.isArray(value)) return value

  return value.map((entry) => {
    if (!isRecord(entry)) return entry
    const { run, screen, actions, ...rest } = entry
    const stored = { ...rest }

    if (run !== undefined) stored.runner = asRunner(run)

    if (screen !== undefined) stored.screen = asRunner(screen)

    if (point === 'columns' && Array.isArray(actions))
      stored.actions = actions.map((action) => {
        if (!isRecord(action)) return action
        const { run: actionRun, ...others } = action

        return { ...others, runner: asRunner(actionRun) }
      })

    return stored
  })
}

function pointers(entry: PackageInputObject) {
  const python = [entry.run, entry.screen]

  if (Array.isArray(entry.actions))
    for (const action of entry.actions)
      if (isRecord(action)) python.push(action.run)

  return {
    python: python.filter((value) => value !== undefined),
    ui: [entry.ui, entry.render, entry.input].filter(
      (value) => value !== undefined,
    ),
  }
}

export function buildPluginPackage(
  files: Record<string, string>,
): PluginPackage {
  const errors = validatePluginFiles(files)

  if (!('plugin.json' in files)) throw new PluginPackageError(errors)
  let raw: PackageInputValue

  try {
    raw = JSON.parse(files['plugin.json'])
  } catch (error) {
    throw new PluginPackageError([
      ...errors,
      `plugin.json is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    ])
  }

  if (!isRecord(raw))
    throw new PluginPackageError([...errors, 'plugin.json must be an object'])

  for (const key of Object.keys(raw))
    if (!TOP_LEVEL.includes(key))
      errors.push(`unknown key in plugin.json: ${key}`)

  const permissions = z
    .array(z.string().regex(SCOPE_RE))
    .safeParse(raw.permissions ?? [])

  const scopes: Scope[] = []

  if (!permissions.success)
    errors.push('permissions must be a list of scopes such as projects:read')
  else
    for (const p of permissions.data) {
      if (!isValidScope(p)) errors.push(`unknown scope: ${p}`)
      else scopes.push(p)
    }

  const remoteDeclaration = parseRemoteDeclaration(raw.remote)
  errors.push(...remoteDeclaration.errors)
  const remote = raw.remote !== undefined

  if (remote && Object.keys(files).some((path) => path.startsWith('python/')))
    errors.push(
      'a plugin with a remote address keeps its code at that address: remove the python/ folder',
    )

  const provides = raw.provides

  const contributions: Record<string, PackageInputValue> = {}

  if (!isRecord(provides)) errors.push('provides must be an object')
  else {
    for (const key of Object.keys(provides))
      if (!PROVIDES.includes(key))
        errors.push(`unknown contribution point: ${key}`)

    if (
      !PROVIDES.some(
        (key) => Array.isArray(provides[key]) && provides[key].length > 0,
      )
    )
      errors.push(
        'a plugin has to provide at least one thing: an operation, calculator, analysis kind, pipeline step, check, search, connector, publisher, notification channel, importer, exporter, preview, same-thing rule, event reaction, instrument parser, label format, barcode format, storage rule, block, panel, table cell display, column, row action, field type, page, settings page, Home widget, report section, record action, block action, slash command or assistant note',
      )
    const usedUi = new Set<string>()

    for (const point of PROVIDES) {
      if (provides[point] === undefined) continue
      contributions[point] = HOOK_POINTS.includes(point)
        ? toStoredHooks(point, provides[point])
        : toStored(provides[point])

      for (const entry of Array.isArray(provides[point]) ? provides[point] : [])
        if (isRecord(entry)) {
          const id = z.string().safeParse(entry.id)

          const where = `provides.${point}.${
            id.success ? id.data : new String(entry.id).toString()
          }`

          if (!HOOK_POINTS.includes(point)) {
            entryExists(entry.run, files, where, errors, remote)

            if (
              point === 'connectors' ||
              point === 'publishers' ||
              (point === 'notification-channels' && entry.parse !== undefined)
            )
              entryExists(entry.parse, files, `${where} parse`, errors, remote)
            else if (point === 'barcode-formats' && entry.parse !== undefined)
              entryExists(entry.parse, files, `${where} parse`, errors, remote)
          } else {
            const { python, ui: bundles } = pointers(entry)

            if (
              python.length === 0 &&
              bundles.length === 0 &&
              !PROVIDES_WITHOUT_PYTHON.includes(point) &&
              point !== 'panels'
            )
              errors.push(`${where} needs a Python function to run`)

            for (const run of python)
              entryExists(run, files, where, errors, remote)

            for (const bundle of bundles) {
              const parsedBundle = z
                .string()
                .regex(PLUGIN_UI_ENTRY_RE)
                .safeParse(bundle)

              if (!parsedBundle.success) continue
              usedUi.add(parsedBundle.data)

              if (!(parsedBundle.data in files))
                errors.push(
                  `${where} ui points at ${parsedBundle.data}, which is not in the package`,
                )
            }
          }
        }
    }

    if (
      usedUi.size === 0 &&
      Object.keys(files).some((path) => path.startsWith('ui/'))
    )
      errors.push(
        'ui/ files need a screen (a block, panel, page, widget, report section, field input or cell renderer) whose ui points at one of them',
      )
  }

  const examples: PluginExample[] = []

  if (raw.examples !== undefined) {
    if (!Array.isArray(raw.examples) || raw.examples.length > 50)
      errors.push(EXAMPLES_MESSAGE)
    else {
      const checked = raw.examples.flatMap((example) => {
        if (!isRecord(example) || !isRecord(example.input)) return []

        const operation = z.string().safeParse(example.operation)
        const point = z.string().safeParse(example.point)
        const id = z.string().safeParse(example.id)

        if (!operation.success && !(point.success && id.success)) return []

        const described: PluginExample = { input: example.input }

        if (operation.success) described.operation = operation.data

        if (point.success && id.success) {
          described.point = point.data
          described.id = id.data
        }

        if (example.output !== undefined) described.output = example.output

        if (example.expect !== undefined) described.expect = example.expect

        return [described]
      })

      if (checked.length !== raw.examples.length) errors.push(EXAMPLES_MESSAGE)
      else examples.push(...checked)
    }
  }

  const python = parsePythonDeclaration(raw.python)
  errors.push(...python.errors)

  const id = z.string().safeParse(raw.id)

  const manifest = {
    id: raw.id,
    name: raw.name,
    version: raw.version,
    source: id.success ? `package:${id.data}` : undefined,
    description: raw.description,
    capabilities: [],

    scopes: scopes.length > 0 ? scopes : ['projects:read'],
    contributions,
  }

  const optional: Partial<
    Pick<PackageInputObject, 'compatibleWith' | 'author' | 'icon'>
  > & {
    python?: typeof python.value
    remote?: typeof remoteDeclaration.value
  } = {}

  if (raw.compatibleWith !== undefined)
    optional.compatibleWith = raw.compatibleWith

  if (raw.author !== undefined) optional.author = raw.author

  if (raw.icon !== undefined) optional.icon = raw.icon

  if (raw.python !== undefined) optional.python = python.value

  if (remoteDeclaration.value !== undefined)
    optional.remote = remoteDeclaration.value

  Object.assign(manifest, optional)

  const problems = validateExtensionManifest(manifest).map((message) =>
    message.replace(/^contributions\./, 'provides.'),
  )

  if (
    !z
      .string()
      .refine((description) => description.trim() !== '')
      .safeParse(raw.description).success
  )
    problems.push('description must be 1-600 characters')
  const knownProblems = new Set(errors)
  errors.push(...problems.filter((message) => !knownProblems.has(message)))

  if (errors.length > 0) throw new PluginPackageError([...new Set(errors)])

  const sorted = Object.keys(files).sort()

  return {
    // SAFETY: validateExtensionManifest above accepted every declaration before this return. This is a compatibility bridge for raw installed input, not a claim of canonical normalization: author whitespace and declaration extras must survive package check/install (package.test.ts). The legacy ExtensionManifest API still conflates raw valid input with normalized output; that type-separation gap is retained deliberately.
    manifest: manifest as ExtensionManifest,
    files,
    sha256: '',
    size: sorted.reduce((sum, path) => sum + byteLength(files[path]), 0),
    examples,
  }
}

export async function readPluginPackage(
  data: Uint8Array,
): Promise<PluginPackage> {
  if (data.byteLength > PLUGIN_MAX_ARCHIVE_BYTES)
    throw new PluginPackageError([
      `a package is at most ${PLUGIN_MAX_ARCHIVE_BYTES / (1024 * 1024)} MiB`,
    ])
  let entries: Record<string, Uint8Array>
  let declared = 0
  let count = 0

  try {
    entries = unzipSync(data, {
      filter: (file) => {
        count += 1
        declared += file.originalSize

        if (
          count > PLUGIN_MAX_FILES + 20 ||
          declared > PLUGIN_MAX_TOTAL_BYTES * 2 ||
          file.originalSize > PLUGIN_MAX_FILE_BYTES * 2
        )
          throw new PluginPackageError(['this package is too large to open'])

        return !file.name.endsWith('/')
      },
    })
  } catch (error) {
    if (error instanceof PluginPackageError) throw error
    throw new PluginPackageError(['this is not a readable zip file'])
  }

  const decoder = new TextDecoder('utf-8', { fatal: true })
  const files: Record<string, string> = {}

  for (const [path, bytes] of Object.entries(entries)) {
    try {
      files[path] = decoder.decode(bytes)
    } catch {
      throw new PluginPackageError([`${path} is not text`])
    }
  }

  const built = buildPluginPackage(files)

  return { ...built, sha256: await hashPluginFiles(files) }
}

export async function hashPluginFiles(
  files: Record<string, string>,
): Promise<string> {
  const encoder = new TextEncoder()
  const parts: Uint8Array[] = []

  for (const path of Object.keys(files).sort()) {
    parts.push(
      encoder.encode(`${path}\n${byteLength(files[path])}\n`),
      encoder.encode(files[path]),
    )
  }

  const joined = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let offset = 0

  for (const part of parts) {
    joined.set(part, offset)
    offset += part.length
  }

  const digest = await crypto.subtle.digest('SHA-256', joined)

  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}
