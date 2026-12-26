import {
  Document,
  LineCounter,
  isMap,
  isNode,
  isScalar,
  isSeq,
  parseDocument,
} from 'yaml'
import type { Node } from 'yaml'
import { z } from 'zod'

import { t } from '#/copy'
import { validatePipelineConfig } from './config'
import { PIPELINE_STEP_KINDS } from './step-kind-names'
import type {
  PipelineConfig,
  PipelineParameter,
  PipelineStepKind,
} from './config'
import { isNoCodeKind } from './no-code/forms'
import { DEFAULT_START_RULES, startRulesSchema } from './start-rules'
import type { StartRules } from './start-rules'
import { noCodeStatement } from './no-code/generate'
import { parseNoCodeForm } from './no-code/schema'

type Path = Array<string | number>

export interface FileProblem {
  line: number

  column: number

  length: number
  message: string
  fix?: FileFix
}

export interface FileFix {
  label: string
  line: number
  column: number
  length: number
  text: string
}

export interface OutlineItem {
  label: string

  kind?: string
  count?: number
  line: number

  endLine: number
  depth: 0 | 1
}

export interface VersionFileResult {
  config: PipelineConfig | null

  startRules?: StartRules
  problems: FileProblem[]
  outline: OutlineItem[]
  lineCount: number
}

export interface VersionFileMeta {
  title?: string

  pipeline: string

  version?: number | null

  versionNote?: string

  startRules?: StartRules

  /** Datasets the file may name, such as DS-0298, to their ids. */
  datasets?: Names
}

export interface VersionFileTarget {
  pipeline?: string[]

  pythonRuntime?: string

  sets?: Record<string, PipelineParameter[]>

  /** Datasets the file may name, such as DS-0298, to their ids. */
  datasets?: Names
}

export const TOP_KEYS = [
  'pipeline',
  'version',
  'mode',
  'include',
  'starts',
  'description',
  'python_runtime',
  'python_requirements',
  'parameters',
  'inputs',
  'steps',
  'output',
  'outputs',
] as const

export const START_KEYS = {
  conditions_match: 'conditionsMatch',
  window: 'window',
  min_new_rows: 'minNewRows',
  wait_minutes: 'waitMinutes',
  missed_runs: 'missedRuns',
}

const WINDOW_KEYS = {
  days: 'days',
  from: 'from',
  to: 'to',
  time_zone: 'timeZone',
}

export type Names = Record<string, string>

const PARAMETER_KEYS = {
  type: 'type',
  required: 'required',
  default: 'default',
  description: 'description',
}

const INPUT_KEYS = {
  required: 'required',
  description: 'description',
  schema: 'schemaId',
  dataset: 'datasetId',
}

export const OUTPUT_KEYS = {
  mode: 'mode',
  schema_version_id: 'schemaVersionId',
  dataset_id: 'datasetId',
  dataset_name: 'datasetName',
  dataset_label: 'datasetLabel',
  field_mapping: 'fieldMapping',
  from: 'from',
}

const ASK_KEYS = {
  question: 'question',
  fields: 'fields',
  asked_user_ids: 'askedUserIds',
  skip_steps: 'skipSteps',
  no_answer: 'noAnswer',
  expires_hours: 'expiresHours',
}

const ACTION_KEYS = {
  operation: 'operation',
  arguments: 'arguments',
  mode: 'mode',
  for_each: 'forEach',
}

const NOTIFY_KEYS = {
  subscription_id: 'subscriptionId',
  payload: 'payload',
}

const PLUGIN_KEYS = { operation: 'operation', arguments: 'arguments' }

const REMOTE_KEYS = {
  connection: 'connection',
  queue: 'queue',
  secret: 'secret',
  script: 'script',
  limit_minutes: 'limitMinutes',
}

const WEB_KEYS = {
  connection: 'connection',
  method: 'method',
  path: 'path',
  secret: 'secret',
  body: 'body',
  items: 'itemsPath',
}

const LAKE_KEYS = { tables: 'tables', sql: 'statement' }

export const STEP_KEYS = ['id', 'note', 'only_if_rows', 'contract'] as const

export const KIND_OBJECTS: Partial<Record<PipelineStepKind, Names>> = {
  plugin: PLUGIN_KEYS,
  remote_job: REMOTE_KEYS,
  lakehouse: LAKE_KEYS,
  web_call: WEB_KEYS,
  ask: ASK_KEYS,
  action: ACTION_KEYS,
  notify: NOTIFY_KEYS,
}

const KIND_WORDS: Record<PipelineStepKind, string> = {
  filter: 'filter',
  join: 'join',
  calculate: 'calculate',
  check_ranges: 'check ranges',
  flag: 'flag',
  sql: 'SQL',
  python: 'Python',
  plugin: 'plugin',
  lakehouse: 'lakehouse',
  remote_job: 'remote job',
  web_call: 'web call',
  ask: 'ask a person',
  action: 'ELN action',
  notify: 'notify',
}

type YamlValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | YamlValue[]
  | { [key: string]: YamlValue }

const yamlValueSchema: z.ZodType<YamlValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.undefined(),
    z.array(yamlValueSchema),
    z.record(z.string(), yamlValueSchema),
  ]),
)

const yamlObjectSchema = z.record(z.string(), yamlValueSchema)

const isObject = (value: YamlValue): value is Record<string, YamlValue> =>
  yamlObjectSchema.safeParse(value).success

const isArrayIndex = (value: Path[number] | undefined): value is number =>
  Number.isInteger(value)

function toYaml<Value>(value: Value): YamlValue | undefined {
  const parsed = yamlValueSchema.safeParse(value)

  return parsed.success ? parsed.data : undefined
}

const invert = (names: Names): Names =>
  Object.fromEntries(Object.entries(names).map(([k, v]) => [v, k]))

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i)

  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]

    row[0] = i

    for (let j = 1; j <= b.length; j++) {
      const keep = row[j]

      row[j] = Math.min(
        row[j] + 1,
        row[j - 1] + 1,
        prev + (a[i - 1] === b[j - 1] ? 0 : 1),
      )
      prev = keep
    }
  }

  return row[b.length]
}

export function closest(word: string, known: readonly string[]): string | null {
  const limit = word.length <= 4 ? 1 : 2
  let best: string | null = null
  let bestDistance = limit + 1

  for (const candidate of known) {
    const d = distance(word.toLowerCase(), candidate.toLowerCase())

    if (d < bestDistance) {
      best = candidate
      bestDistance = d
    }
  }

  return best
}

interface Place {
  line: number
  column: number
  length: number
}

function locator(doc: Document.Parsed, counter: LineCounter, text: string) {
  return (path: Path, target: 'key' | 'value' = 'value'): Place => {
    let node: Node | null = doc.contents
    let key: Node | null = null
    let found = 0

    for (const segment of path) {
      if (isMap(node)) {
        const pair = node.items.find(
          (item) => isScalar(item.key) && String(item.key.value) === segment,
        )

        if (!pair || !isNode(pair.value)) break
        key = isNode(pair.key) ? pair.key : null
        node = pair.value
      } else if (isSeq(node) && isArrayIndex(segment)) {
        const item = node.items.at(segment)

        if (!isNode(item)) break
        key = null
        node = item
      } else break

      found += 1
    }

    const withRange = (value: Node | null): [number, number] | null => {
      if (!isNode(value)) return null
      const [start, end] = value.range ?? []

      return start === undefined || end === undefined ? null : [start, end]
    }

    const range = (target === 'key' || !found ? withRange(key) : null) ??
      withRange(node) ??
      withRange(key) ?? [0, 0]

    const at = counter.linePos(range[0])
    const lineEnd = text.indexOf('\n', range[0])
    const end = Math.min(range[1], lineEnd === -1 ? text.length : lineEnd)

    return {
      line: at.line,
      column: at.col,
      length: Math.max(1, end - range[0]),
    }
  }
}

interface Report {
  (
    path: Path,
    message: string,
    options?: { key?: boolean; suggest?: readonly string[]; word?: string },
  ): void
}

function readKeys(
  value: YamlValue,
  names: Names,
  path: Path,
  report: Report,
  what: string,
): Record<string, YamlValue> | null {
  if (!isObject(value)) {
    report(
      path,
      t('features.pipelineVersionFile.problems.mustBeMapping', { what }),
    )

    return null
  }

  const out: Record<string, YamlValue> = {}

  for (const [key, entry] of Object.entries(value)) {
    if (!Object.hasOwn(names, key)) {
      report(
        [...path, key],
        t('features.pipelineVersionFile.problems.unknownKey', { key, what }),
        {
          key: true,
          suggest: Object.keys(names),
          word: key,
        },
      )
      continue
    }

    const stored = names[key]

    out[stored] = entry
  }

  return out
}

function readIncludes(
  value: Record<string, YamlValue>,
  config: Record<string, YamlValue>,
  report: Report,
  sets: Record<string, PipelineParameter[]>,
): void {
  if (!('include' in value)) return

  if (!Array.isArray(value.include)) {
    report(['include'], t('features.pipelineVersionFile.problems.includeList'))

    return
  }

  const own = z
    .array(z.looseObject({ name: z.string() }))
    .safeParse(config.parameters)

  const taken = new Map<string, string>()

  for (const entry of own.success ? own.data : []) taken.set(entry.name, '')

  const include: Array<{ set: string; parameters: string[] }> = []
  const brought: YamlValue[] = []

  value.include.forEach((entry, index) => {
    const key = z.string().safeParse(entry).data ?? ''
    const found = Object.hasOwn(sets, key) ? sets[key] : undefined

    if (!found) {
      const label = key || JSON.stringify(entry) || ''

      report(
        ['include', index],
        t('features.pipelineVersionFile.problems.noSetCalled', {
          name: label,
        }),
        { suggest: Object.keys(sets), word: label },
      )

      return
    }

    for (const parameter of found) {
      const before = taken.get(parameter.name)

      if (before !== undefined)
        report(
          ['include', index],
          t('features.pipelineVersionFile.problems.setParameterTaken', {
            name: parameter.name,
            where: before || 'the file',
          }),
        )

      taken.set(parameter.name, key)
    }

    include.push({ set: key, parameters: found.map((p) => p.name) })

    for (const parameter of found) {
      const loaded = toYaml(parameter)

      if (loaded !== undefined) brought.push(loaded)
    }
  })

  config.include = include
  config.parameters = [
    ...brought,
    ...(Array.isArray(config.parameters) ? config.parameters : []),
  ]
}

function readOutputs(
  value: Record<string, YamlValue>,
  config: Record<string, YamlValue>,
  report: Report,
): void {
  if ('output' in value && 'outputs' in value) {
    report(
      ['outputs'],
      t('features.pipelineVersionFile.problems.outputTwice'),
      { key: true },
    )

    return
  }

  if ('output' in value) {
    config.output =
      readKeys(value.output, OUTPUT_KEYS, ['output'], report, 'output') ??
      undefined

    return
  }

  if (!('outputs' in value)) return

  if (!Array.isArray(value.outputs) || value.outputs.length === 0) {
    report(
      ['outputs'],
      t('features.pipelineVersionFile.problems.outputsMustBeList'),
    )

    return
  }

  const read = value.outputs.map((entry, index) =>
    readKeys(entry, OUTPUT_KEYS, ['outputs', index], report, 'output'),
  )

  config.output = read[0] ?? undefined

  if (read.length > 1)
    config.moreOutputs = read.slice(1).filter((entry) => entry !== null)
}

function readStep(
  raw: YamlValue,
  index: number,
  ids: readonly string[],
  report: Report,
): Record<string, YamlValue> | null {
  const path: Path = ['steps', index]

  if (!isObject(raw)) {
    report(path, t('features.pipelineVersionFile.problems.stepMustBeMapping'))

    return null
  }

  const kinds = Object.keys(raw).filter((key) =>
    PIPELINE_STEP_KINDS.some((kind) => kind === key),
  )

  let typo = false
  const kindKeys = new Set(kinds)
  const knownStepKeys = new Set<string>(STEP_KEYS)

  for (const key of Object.keys(raw)) {
    if (kindKeys.has(key) || knownStepKeys.has(key)) continue

    typo = true
    report(
      [...path, key],
      t('features.pipelineVersionFile.problems.unknownKey', {
        key,
        what: 'step',
      }),
      {
        key: true,
        suggest: [...STEP_KEYS, ...PIPELINE_STEP_KINDS],
        word: key,
      },
    )
  }

  if (kinds.length === 0) {
    if (!typo)
      report(
        path,
        t('features.pipelineVersionFile.problems.stepNeedsKind', {
          kinds: PIPELINE_STEP_KINDS.join(', '),
        }),
      )

    return null
  }

  if (kinds.length > 1) {
    report(
      [...path, kinds[1]],
      t('features.pipelineVersionFile.problems.stepOneKind'),
      { key: true },
    )

    return null
  }

  const kind = PIPELINE_STEP_KINDS.find((known) => known === kinds[0])

  if (!kind) return null

  const step: Record<string, YamlValue> = {}
  step.kind = kind

  if ('id' in raw) step.name = raw.id
  else report(path, t('features.pipelineVersionFile.problems.stepNeedsId'))

  if ('note' in raw) step.note = raw.note

  if ('only_if_rows' in raw) step.onlyIfRows = raw.only_if_rows

  const settings = raw[kind]
  const at: Path = [...path, kind]

  if (kind === 'sql' || kind === 'python') {
    step.statement = settings

    if ('contract' in raw && kind === 'python') step.contract = raw.contract
    else if ('contract' in raw)
      report(
        [...path, 'contract'],
        t('features.pipelineVersionFile.problems.contractOnlyPython'),
        { key: true },
      )
  } else if (isNoCodeKind(kind)) {
    const form = parseNoCodeForm(
      kind,
      z.json().safeParse(settings).data ?? null,
    )

    step.form = settings

    if (!form) {
      report(at, t('data.noCode.formInvalid'))
    } else {
      const made = noCodeStatement(kind, form)

      if (made.ok) step.statement = made.statement
      else report(at, made.reason)
    }

    if ('contract' in raw)
      report(
        [...path, 'contract'],
        t('features.pipelineVersionFile.problems.contractOnlyPython'),
        { key: true },
      )
  } else {
    const names = KIND_OBJECTS[kind]

    const read = names
      ? readKeys(settings, names, at, report, KIND_WORDS[kind])
      : null

    if (read && kind === 'remote_job') {
      step.remoteJob = read
    } else if (read && kind === 'web_call') {
      step.webCall = read
    } else if (read && kind === 'lakehouse') {
      step.statement = read.statement
      step.lake = { tables: read.tables }
    } else if (read) {
      step[kind] = read

      if (kind === 'ask') read.fields ??= []

      if (kind === 'ask' && Array.isArray(read.skipSteps)) {
        const idSet = new Set(ids)

        read.skipSteps.forEach((skip, n) => {
          const name = z.string().safeParse(skip).data

          if (name !== undefined && !idSet.has(name))
            report(
              [...at, 'skip_steps', n],
              t('features.pipelineVersionFile.problems.noStepCalled', {
                name,
              }),
              {
                suggest: ids,
                word: name,
              },
            )
        })
      }
    }

    if ('contract' in raw)
      report(
        [...path, 'contract'],
        t('features.pipelineVersionFile.problems.contractOnlyPython'),
        { key: true },
      )
  }

  return step
}

function readStarts(
  value: Record<string, YamlValue>,
  report: Report,
): StartRules | undefined {
  if (!('starts' in value)) return undefined

  const at: Path = ['starts']
  const read = readKeys(value.starts, START_KEYS, at, report, 'starts')

  if (!read) return undefined

  if (isObject(read.window)) {
    const window = readKeys(
      read.window,
      WINDOW_KEYS,
      [...at, 'window'],
      report,
      'window',
    )

    if (window) read.window = window
  }

  const parsed = startRulesSchema.safeParse(read)

  if (parsed.success) return parsed.data

  const fileNames = new Map<string, string>([
    ...Object.entries(invert(WINDOW_KEYS)),
    ...Object.entries(invert(START_KEYS)),
  ])

  const fileKey = (stored: PropertyKey): string | number => {
    const name = z.string().safeParse(stored).data

    return name === undefined ? String(stored) : (fileNames.get(name) ?? name)
  }

  for (const issue of parsed.error.issues)
    report(
      [...at, ...issue.path.map(fileKey)],
      t('features.pipelineVersionFile.problems.startRule', {
        message: issue.message.toLowerCase(),
      }),
      { key: false },
    )

  return undefined
}

const datasetPlaces = (config: Record<string, YamlValue>) =>
  [config.inputs, [config.output], config.moreOutputs]
    .flatMap((list) => (Array.isArray(list) ? list : []))
    .filter(isObject)

const datasetNumber = z.string()

/** Puts the ids of datasets the file calls by their number in their place. */
function nameDatasets(config: Record<string, YamlValue>, datasets: Names) {
  for (const place of datasetPlaces(config)) {
    const named = datasetNumber.safeParse(place.datasetId)
    const id = named.success ? datasets[named.data] : undefined

    if (id) place.datasetId = id
  }
}

/** The datasets a file calls by number or name, to look up before reading it. */
export function datasetsNamedIn(text: string): string[] {
  const value: YamlValue = parseDocument(text).toJS() ?? null

  if (!isObject(value)) return []

  const named = [
    ...(isObject(value.inputs)
      ? Object.values(value.inputs).map((i) => isObject(i) && i.dataset)
      : []),
    ...[
      value.output,
      ...(Array.isArray(value.outputs) ? value.outputs : []),
    ].map((o) => isObject(o) && o.dataset_id),
  ]

  return [
    ...new Set(
      named.flatMap((entry) => {
        const name = z.string().min(1).safeParse(entry)

        return name.success && !z.guid().safeParse(entry).success
          ? [name.data]
          : []
      }),
    ),
  ]
}

function readNamed(
  value: YamlValue,
  names: Names,
  path: Path,
  report: Report,
  what: string,
): Array<Record<string, YamlValue>> | null {
  if (!isObject(value)) {
    report(
      path,
      t('features.pipelineVersionFile.problems.mustBeMapping', {
        what: `${what}s`,
      }),
    )

    return null
  }

  const list: Array<Record<string, YamlValue>> = []

  for (const [name, entry] of Object.entries(value)) {
    const read = readKeys(entry, names, [...path, name], report, what)

    if (read) list.push({ name, ...read })
  }

  return list
}

const SEGMENT = /(?<name>[^.[\]]+)|\[(?<index>\d+)\]/g

function fieldSegments(field: string): Path {
  return [...field.matchAll(SEGMENT)].map((m) => {
    const index = m.groups?.index

    return index === undefined ? (m.groups?.name ?? '') : Number(index)
  })
}

function pathOfField(
  field: string,
  config: PipelineConfig,
  outputsList = false,
): Path {
  const [head, ...rest] = fieldSegments(field)
  const second = rest.at(0)

  const renamed = (names: Names, key: Path[number] | undefined): Path => {
    if (key === undefined) return []

    const name = z.string().safeParse(key).data

    return [name === undefined ? key : (invert(names)[name] ?? name)]
  }

  switch (head) {
    case 'parameters':
    case 'inputs': {
      if (!isArrayIndex(second)) return [head]
      const list = head === 'parameters' ? config.parameters : config.inputs
      const name = list.at(second)?.name

      if (!name) return [head]
      const tail = rest.slice(1)
      const names = head === 'parameters' ? PARAMETER_KEYS : INPUT_KEYS

      if (tail[0] === 'name') return [head, name]

      return [head, name, ...renamed(names, tail[0]), ...tail.slice(1)]
    }

    case 'steps': {
      if (!isArrayIndex(second)) return ['steps']
      const step = config.steps.at(second)
      const base: Path = ['steps', second]

      if (!step) return base
      const key = rest.at(1)
      const deeper = rest.slice(2)

      if (key === undefined) return base

      if (key === 'name') return [...base, 'id']

      if (key === 'note') return [...base, 'note']

      if (key === 'onlyIfRows') return [...base, 'only_if_rows']

      if (step.kind === 'lakehouse') {
        if (key === 'statement') return [...base, 'lakehouse', 'sql']

        if (key === 'lake') return [...base, 'lakehouse', 'tables']
      }

      if (step.kind === 'web_call' && key === 'webCall')
        return [
          ...base,
          'web_call',
          ...renamed(WEB_KEYS, deeper[0]),
          ...deeper.slice(1),
        ]

      if (step.kind === 'remote_job' && key === 'remoteJob')
        return [
          ...base,
          'remote_job',
          ...renamed(REMOTE_KEYS, deeper[0]),
          ...deeper.slice(1),
        ]

      if (key === 'kind' || key === 'statement') return [...base, step.kind]

      if (key === 'contract') return [...base, 'contract', ...deeper]

      if (key === 'form') return [...base, step.kind, ...deeper]

      const names = KIND_OBJECTS[step.kind]

      if (key === step.kind && names)
        return [
          ...base,
          step.kind,
          ...renamed(names, deeper[0]),
          ...deeper.slice(1),
        ]

      return [...base, step.kind]
    }

    case 'moreOutputs':
      return [
        'outputs',
        ...(isArrayIndex(second) ? [second + 1] : []),
        ...renamed(OUTPUT_KEYS, rest.at(1)),
        ...rest.slice(2),
      ]
    case 'output':
      return [
        ...(outputsList ? ['outputs', 0] : ['output']),
        ...renamed(OUTPUT_KEYS, second),
        ...rest.slice(1),
      ]
    case 'description':
      return ['description']
    case 'pythonRuntime':
      return ['python_runtime']
    case 'pythonRequirements':
      return ['python_requirements', ...rest]
    case 'mode':
      return ['mode']
    default:
      return []
  }
}

const EMPTY_FILE_LINES = 1

export function checkVersionFile(
  text: string,
  target: VersionFileTarget = {},
): VersionFileResult {
  const counter = new LineCounter()
  const doc = parseDocument(text, { lineCounter: counter, uniqueKeys: true })
  const where = locator(doc, counter, text)
  const problems: FileProblem[] = []

  const lineCount = Math.max(
    EMPTY_FILE_LINES,
    text.replace(/\n$/, '').split('\n').length,
  )

  const outline = outlineOf(doc, counter, lineCount)

  const add = (place: Place, message: string, fix?: FileFix) => {
    if (
      !problems.some((p) => p.line === place.line && p.column === place.column)
    )
      problems.push({ ...place, message, fix })
  }

  for (const error of doc.errors) {
    const start = error.pos[0]
    const at = counter.linePos(start)
    const lineEnd = text.indexOf('\n', start)

    add(
      {
        line: at.line,
        column: at.col,
        length: Math.max(
          1,
          Math.min(error.pos[1], lineEnd === -1 ? text.length : lineEnd) -
            start,
        ),
      },
      error.message.split('\n')[0].replace(/\.$/, ''),
    )
  }

  if (doc.errors.length) return finish(problems, null, outline, lineCount)

  const report: Report = (path, message, options) => {
    const place = where(path, options?.key ? 'key' : 'value')

    const guess =
      options?.word && options.suggest
        ? closest(options.word, options.suggest)
        : null

    add(
      place,
      guess
        ? t('features.pipelineVersionFile.problems.didYouMean', {
            message,
            guess,
          })
        : message,
      guess
        ? {
            label: t('features.pipelineVersionFile.problems.changeTo', {
              to: guess,
            }),
            ...place,
            text: guess,
          }
        : undefined,
    )
  }

  const value: YamlValue = doc.toJS()

  if (!isObject(value)) {
    report(
      [],
      t('features.pipelineVersionFile.problems.mustBeMapping', {
        what: 'The file',
      }),
    )

    return finish(problems, null, outline, lineCount)
  }

  for (const key of Object.keys(value)) {
    if (TOP_KEYS.some((known) => known === key)) continue

    report(
      [key],
      t('features.pipelineVersionFile.problems.unknownKey', {
        key,
        what: 'file',
      }),
      {
        key: true,
        suggest: TOP_KEYS,
        word: key,
      },
    )
  }

  const names = target.pipeline?.filter(Boolean) ?? []

  if (names.length) {
    const pipeline = z.string().safeParse(value.pipeline)

    if (!pipeline.success)
      report(
        [],
        t('features.pipelineVersionFile.problems.needsPipeline', {
          name: names[0],
        }),
      )
    else if (
      !names.some((n) => n.toLowerCase() === pipeline.data.toLowerCase())
    )
      report(
        ['pipeline'],
        t('features.pipelineVersionFile.problems.otherPipeline', {
          name: names[0],
          found: pipeline.data,
        }),
      )
  }

  if ('mode' in value && value.mode !== 'advanced')
    report(['mode'], t('features.pipelineVersionFile.problems.modeAdvanced'))

  if (
    value.version !== undefined &&
    value.version !== null &&
    !Number.isInteger(value.version)
  )
    report(
      ['version'],
      t('features.pipelineVersionFile.problems.versionNumber'),
    )

  const ids = Array.isArray(value.steps)
    ? value.steps.map(
        (s) => z.string().safeParse(isObject(s) ? s.id : undefined).data ?? '',
      )
    : []

  const config: Record<string, YamlValue> = {}
  config.configVersion = 2
  config.mode = 'advanced'
  config.description = value.description
  config.pythonRuntime = value.python_runtime
  config.pythonRequirements = value.python_requirements
  config.parameters =
    'parameters' in value
      ? (readNamed(
          value.parameters,
          PARAMETER_KEYS,
          ['parameters'],
          report,
          'parameter',
        ) ?? [])
      : []
  config.inputs =
    'inputs' in value
      ? (readNamed(value.inputs, INPUT_KEYS, ['inputs'], report, 'input') ?? [])
      : []
  config.output = { mode: 'none', datasetLabel: '' }

  const startRules = readStarts(value, report)

  readOutputs(value, config, report)
  nameDatasets(config, target.datasets ?? {})
  readIncludes(value, config, report, target.sets ?? {})

  if (!Array.isArray(value.steps)) {
    if ('steps' in value)
      report(
        ['steps'],
        t('features.pipelineVersionFile.problems.stepsMustBeList'),
      )
    else report([], t('features.pipelineVersionFile.problems.needsSteps'))

    config.steps = []
  } else {
    config.steps = value.steps
      .map((raw, index) => readStep(raw, index, ids, report))
      .filter((step) => step !== null)
  }

  for (const key of ['description', 'pythonRuntime', 'pythonRequirements'])
    if (config[key] === undefined) delete config[key]

  const built = z.custom<PipelineConfig>().safeParse(config)

  if (
    built.success &&
    built.data.pythonRuntime === undefined &&
    target.pythonRuntime &&
    built.data.steps.some((step) => step.kind === 'python')
  )
    built.data.pythonRuntime = target.pythonRuntime

  if (!built.success || problems.length)
    return finish(problems, null, outline, lineCount)

  const firstPythonStep = built.data.steps.findIndex(
    (step) => step.kind === 'python',
  )

  for (const error of validatePipelineConfig(built.data)) {
    let path = pathOfField(error.field, built.data, 'outputs' in value)

    if (error.field === 'pythonRuntime' && value.python_runtime === undefined) {
      path = ['steps', firstPythonStep, 'python']
    }

    add(
      where(path, error.field.endsWith('.name') ? 'key' : 'value'),
      error.message,
    )
  }

  const result = finish(
    problems,
    problems.length ? null : built.data,
    outline,
    lineCount,
  )

  if (result.config && startRules) result.startRules = startRules

  return result
}

function finish(
  problems: FileProblem[],
  config: PipelineConfig | null,
  outline: OutlineItem[],
  lineCount: number,
): VersionFileResult {
  return {
    config,
    problems: [...problems].sort(
      (a, b) => a.line - b.line || a.column - b.column,
    ),
    outline,
    lineCount,
  }
}

const SECTION_LABELS = new Map<string, string>([
  ['include', 'Includes'],
  ['starts', 'Starts'],
  ['parameters', 'Parameters'],
  ['inputs', 'Inputs'],
  ['steps', 'Steps'],
  ['output', 'Output'],
  ['outputs', 'Outputs'],
])

function outlineOf(
  doc: Document.Parsed,
  counter: LineCounter,
  lineCount: number,
): OutlineItem[] {
  const root = doc.contents

  if (!isMap(root)) return []

  const line = (node: Node | null): number => {
    if (!isNode(node)) return 1
    const start = node.range?.[0]

    return start === undefined ? 1 : counter.linePos(start).line
  }

  const items: OutlineItem[] = []
  const pairs = root.items.filter((pair) => isScalar(pair.key))

  pairs.forEach((pair, index) => {
    const key = isScalar(pair.key) ? String(pair.key.value) : ''
    const label = SECTION_LABELS.get(key)

    if (!label) return
    const start = line(pair.key)
    const next = pairs.at(index + 1)
    const endLine = next ? line(next.key) - 1 : lineCount
    const value = pair.value

    const count = isMap(value)
      ? value.items.length
      : isSeq(value)
        ? value.items.length
        : undefined

    items.push({
      label,
      count: key === 'output' ? undefined : count,
      line: start,
      endLine,
      depth: 0,
    })

    if (key === 'steps' && isSeq(value)) {
      value.items.forEach((step, n) => {
        if (!isMap(step)) return
        const after = value.items.at(n + 1)
        const id = z.string().safeParse(step.get('id')).data
        const kind = PIPELINE_STEP_KINDS.find((k) => step.has(k))

        items.push({
          label: id ?? `step ${n + 1}`,
          kind: kind ? KIND_WORDS[kind] : undefined,
          line: line(step),
          endLine: after ? line(after) - 1 : endLine,
          depth: 1,
        })
      })
    }
  })

  return items
}

function writeKeys<Value extends object>(
  value: Value,
  names: Names,
): YamlValue {
  const source = new Map(Object.entries(value))
  const stored = invert(names)
  const out: Record<string, YamlValue> = {}

  for (const [fileKey, storedKey] of Object.entries(names)) {
    const entry = source.get(storedKey)
    const parsed = yamlValueSchema.safeParse(entry)

    if (entry !== undefined && entry !== null && parsed.success)
      out[fileKey] = parsed.data
  }

  for (const [key, entry] of source) {
    if (key in stored) continue
    const parsed = yamlValueSchema.safeParse(entry)

    if (entry !== undefined && entry !== null && parsed.success)
      out[key] = parsed.data
  }

  return out
}

function writeStarts(rules: StartRules): Record<string, YamlValue> | null {
  const out: Record<string, YamlValue> = {}

  if (rules.conditionsMatch !== DEFAULT_START_RULES.conditionsMatch)
    out.conditions_match = rules.conditionsMatch

  if (rules.window) out.window = writeKeys(rules.window, WINDOW_KEYS)

  if (rules.minNewRows !== null) out.min_new_rows = rules.minNewRows

  if (rules.waitMinutes !== DEFAULT_START_RULES.waitMinutes)
    out.wait_minutes = rules.waitMinutes

  if (rules.missedRuns !== DEFAULT_START_RULES.missedRuns)
    out.missed_runs = rules.missedRuns

  return Object.keys(out).length ? out : null
}

function writeNamed(list: ReadonlyArray<{ name: string }>, names: Names) {
  return Object.fromEntries(
    list.map(({ name, ...rest }) => [name, writeKeys(rest, names)]),
  )
}

function writeStep(step: PipelineConfig['steps'][number]): YamlValue {
  const entry: Record<string, YamlValue> = {}
  entry.id = step.name

  if (step.note) entry.note = step.note

  if ('onlyIfRows' in step && step.onlyIfRows === true)
    entry.only_if_rows = true

  switch (step.kind) {
    case 'sql':
    case 'python':
      entry[step.kind] = step.statement

      if (step.kind === 'python' && step.contract)
        entry.contract = toYaml(step.contract)
      break
    case 'plugin':
      entry.plugin = writeKeys(step.plugin, PLUGIN_KEYS)
      break
    case 'remote_job':
      entry.remote_job = writeKeys(step.remoteJob, REMOTE_KEYS)
      break
    case 'web_call':
      entry.web_call = writeKeys(step.webCall, WEB_KEYS)
      break
    case 'lakehouse':
      entry.lakehouse = writeKeys(
        { tables: step.lake.tables, statement: step.statement },
        LAKE_KEYS,
      )
      break
    case 'ask':
      entry.ask = writeKeys(step.ask, ASK_KEYS)
      break
    case 'action':
      entry.action = writeKeys(step.action, ACTION_KEYS)
      break
    case 'notify':
      entry.notify = writeKeys(step.notify, NOTIFY_KEYS)
      break
    default:
      entry[step.kind] = toYaml(step.form)
  }

  return entry
}

export function versionFileText(
  config: PipelineConfig,
  meta: VersionFileMeta,
): string {
  const body: Record<string, YamlValue> = {}
  body.pipeline = meta.pipeline
  body.version = meta.version ?? undefined
  body.mode = config.mode
  body.include = config.include?.length
    ? config.include.map((i) => i.set)
    : undefined
  body.description = config.description || undefined
  body.python_requirements = config.pythonRequirements?.length
    ? config.pythonRequirements
    : undefined

  const included = new Set((config.include ?? []).flatMap((i) => i.parameters))
  const own = config.parameters.filter((p) => !included.has(p.name))

  if (own.length) body.parameters = writeNamed(own, PARAMETER_KEYS)

  // A dataset is written by its number where that is known.
  const numbers = invert(meta.datasets ?? {})

  const numbered = <T extends { datasetId?: string }>(place: T): T => {
    const number = place.datasetId ? numbers[place.datasetId] : undefined

    return number ? { ...place, datasetId: number } : place
  }

  if (config.inputs.length)
    body.inputs = writeNamed(config.inputs.map(numbered), INPUT_KEYS)

  const starts = meta.startRules ? writeStarts(meta.startRules) : null

  if (starts) body.starts = starts

  body.steps = config.steps.map(writeStep)

  if (config.moreOutputs?.length)
    body.outputs = [config.output, ...config.moreOutputs].map((output) =>
      writeKeys(numbered(output), OUTPUT_KEYS),
    )
  else body.output = writeKeys(numbered(config.output), OUTPUT_KEYS)

  const doc = new Document(body)

  if (meta.title && isMap(doc.contents))
    doc.contents.commentBefore = ` ${meta.title}`

  if (meta.versionNote && meta.version != null && isMap(doc.contents)) {
    const version = doc.contents.items.find(
      (pair) => isScalar(pair.key) && pair.key.value === 'version',
    )

    if (version && isScalar(version.value))
      version.value.comment = ` ${meta.versionNote}`
  }

  flowSmallMaps(doc, ['parameters', 'inputs'])

  return doc.toString({ lineWidth: 0 })
}

function flowSmallMaps(doc: Document, keys: string[]) {
  const root = doc.contents

  if (!isMap(root)) return

  for (const key of keys) {
    const section = root.get(key, true)

    if (!isMap(section)) continue

    for (const pair of section.items) {
      const entry = pair.value

      if (
        isMap(entry) &&
        entry.items.length <= 4 &&
        entry.items.every(
          (p) => isScalar(p.value) && scalarText(p.value.value).length < 40,
        )
      )
        entry.flow = true
    }
  }
}

export function formatVersionFile(text: string): string {
  const doc = parseDocument(text, { uniqueKeys: true })

  return doc.errors.length ? text : doc.toString({ lineWidth: 0 })
}

export function applyFix(text: string, fix: FileFix): string {
  const lines = text.split('\n')

  const before = lines
    .slice(0, fix.line - 1)
    .reduce((sum, l) => sum + l.length + 1, 0)

  const start = before + fix.column - 1

  return text.slice(0, start) + fix.text + text.slice(start + fix.length)
}

export function lineOffset(text: string, line: number): number {
  return text
    .split('\n')
    .slice(0, line - 1)
    .reduce((sum, l) => sum + l.length + 1, 0)
}

function scalarText<Value>(value: Value): string {
  return value === null || value === undefined ? '' : JSON.stringify(value)
}
