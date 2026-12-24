import { z } from 'zod'

import { t } from '#/copy'

import { cardAction } from './assistant-card-actions'
import { WORKSPACE_TOOL_NAME } from './assistant-workspace'

export type StepState = 'running' | 'done' | 'failed'

type Verb =
  | 'open'
  | 'read'
  | 'search'
  | 'lookup'
  | 'check'
  | 'find'
  | 'run'
  | 'convert'
  | 'use'
  | 'prepare'

type Family = 'search' | 'lookup' | 'open'

export interface StepWords {
  verb: Verb

  noun: string

  ref?: string

  term?: string

  where?: string
  family?: Family

  lists?: boolean

  refFromResult?: boolean
}

export interface StepCall {
  toolName: string
  input: unknown
  state: StepState

  refs?: readonly string[]

  error?: string
}

const bag = z.record(z.string(), z.json())

type Args = Record<string, z.core.util.JSONType>

const argsOf = <Value>(input: Value): Args => bag.safeParse(input).data ?? {}

const stringArg = (args: Args, ...keys: string[]): string | undefined => {
  for (const key of keys) {
    const value = z.string().trim().min(1).safeParse(args[key]).data

    if (value) return value
  }

  return undefined
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const nameArg = (args: Args, ...keys: string[]): string | undefined => {
  const value = stringArg(args, ...keys)

  return value && !UUID.test(value) ? value.slice(0, 60) : undefined
}

const quoted = (value: string | undefined): string | undefined =>
  value ? `“${value.slice(0, 40)}”` : undefined

const humane = (value: string): string => value.replaceAll('_', ' ')

const termOf = (args: Args): string | undefined =>
  quoted(stringArg(args, 'query', 'contains', 'name', 'search', 'text'))

const whereOf = (args: Args): string | undefined => {
  const filters = z.record(z.string(), z.string()).safeParse(args.filters).data

  if (!filters) return undefined

  const parts = Object.entries(filters)
    .slice(0, 3)
    .map(([key, value]) => `${humane(key)} is ${value.slice(0, 40)}`)

  return parts.length > 0 ? parts.join(' and ') : undefined
}

const recordArg = (args: Args, ...keys: string[]): string | undefined =>
  nameArg(args, ...(keys.length > 0 ? keys : ['record', 'recordId']))

type Spec = (args: Args) => StepWords

const search = (noun: string, term?: (args: Args) => string | undefined) =>
  ((args) => ({
    verb: 'search',
    noun,
    term: (term ?? termOf)(args),
    family: 'search',
    lists: true,
  })) satisfies Spec

const lookupArea = (fallback: string) =>
  ((args) => {
    const area = stringArg(args, 'area', 'resource')

    return {
      verb: 'lookup',
      noun: `${args.openOnly === true ? 'open ' : ''}${area ? humane(area) : fallback}`,
      term: termOf(args),
      where: whereOf(args),
      family: 'lookup',
      lists: true,
    }
  }) satisfies Spec

const open = (noun: string, ...keys: string[]) =>
  ((args) => ({
    verb: 'open',
    noun,
    ref: recordArg(args, ...keys),
    family: 'open',
    refFromResult: true,
  })) satisfies Spec

const about = (verb: Verb, noun: string, ...keys: string[]) =>
  ((args) => ({
    verb,
    noun,
    ref: recordArg(args, ...keys),
    refFromResult: true,
  })) satisfies Spec

const plain = (verb: Verb, noun: string) =>
  (() => ({ verb, noun })) satisfies Spec

const READ_SPECS = {
  'sheetbase.context.assemble': (args) => {
    const refs = z
      .array(z.looseObject({ kind: z.string() }))
      .safeParse(args.objectRefs).data

    const kinds = [...new Set((refs ?? []).map((ref) => humane(ref.kind)))]

    return {
      verb: 'read',
      noun: kinds.length === 1 ? (kinds[0] ?? 'page') : 'this page',
      refFromResult: kinds.length === 1,
    }
  },
  'sheetbase.canonical.read': lookupArea('the workspace'),
  'sheetbase.search': search('the workspace'),
  'sheetbase.search.semantic': search('the lab’s work by meaning'),
  'sheetbase.literature.search': search('published papers'),
  'sheetbase.storage.readings': (args) => ({
    verb: 'check',
    noun:
      args.outOfRangeOnly === true
        ? 'out-of-range freezer and room readings'
        : 'freezer and room readings',
  }),
  'sheetbase.dataset_rows.query': about('read', 'rows of dataset', 'datasetId'),
  'sheetbase.dataset_version_rows.query': about(
    'read',
    'rows of a saved version of dataset',
    'datasetId',
  ),
  'sheetbase.sheet_instance_rows.query': about(
    'read',
    'rows of sheet',
    'instanceId',
  ),
  'sheetbase.guide': (args) => ({
    verb: 'check',
    noun: 'the Sheetbase guide',
    term: quoted(stringArg(args, 'topic', 'resource', 'name')),
  }),
  [WORKSPACE_TOOL_NAME]: (args) => {
    const pages = z
      .array(
        z.looseObject({
          route: z.string(),
          title: z.string().optional(),
        }),
      )
      .safeParse(args.pages).data

    const names = (pages ?? []).map((page) => page.title ?? humane(page.route))

    return {
      verb: 'open',
      noun: `${names.length > 0 ? names.join(', ') : 'pages'} in your workspace`,
    }
  },
  'sheetbase.schedule.read': (args) => ({
    verb: 'read',
    noun: args.mine === true ? 'your bookings' : 'the schedule',
    term: quoted(nameArg(args, 'instrument')),
  }),
  'sheetbase.schedule.free_time': (args) => ({
    verb: 'find',
    noun: 'free time',
    term: quoted(nameArg(args, 'instrument')),
  }),
  'sheetbase.lab.list': lookupArea('the lab'),
  'sheetbase.facility.report': (args) => ({
    verb: 'read',
    noun: `${stringArg(args, 'report') ?? 'spend and usage'} report`,
    term: quoted(
      stringArg(args, 'period') === undefined
        ? undefined
        : humane(stringArg(args, 'period') ?? ''),
    ),
  }),
  'sheetbase.inbox.read': plain('check', 'what is waiting on you'),
  'sheetbase.steps.read': about('read', 'steps of experiment'),
  'sheetbase.series.read': about('read', 'series of experiment'),
  'sheetbase.parts.read': about('read', 'parts of experiment'),
  'sheetbase.gates.read': about('check', 'what holds back experiment'),
  'sheetbase.blockers.read': (args) => {
    const record = recordArg(args, 'record')

    return record
      ? { verb: 'check', noun: 'what holds up', ref: record }
      : { verb: 'check', noun: 'what holds up your experiments' }
  },
  'sheetbase.protocol.read': (args) =>
    'recordId' in args
      ? open('protocol', 'recordId')(args)
      : search('protocols')(args),
  'sheetbase.protocols.read': open('protocol', 'protocol'),
  'sheetbase.stock.read': search('stock'),
  'sheetbase.data_check.report': plain('check', 'your setup for good data'),
  'sheetbase.reviews.moved': plain(
    'check',
    'reviewed notebooks for later changes',
  ),
  'sheetbase.plugin_store.read': plain('read', 'what a plug-in has saved'),
  'sheetbase.template.list': search('templates'),
  'sheetbase.templates.read': open('template', 'template'),
  'sheetbase.models.read': open('record model', 'model'),
  'sheetbase.sheet_definitions.read': open('sheet layout', 'definition'),
  'sheetbase.model.dependencies': about(
    'check',
    'what depends on record model',
    'model',
  ),
  'sheetbase.agents.list': lookupArea('agent activity'),
  'sheetbase.ai_preferences.list': plain('read', 'the saved assistant notes'),
  'sheetbase.changes.recent': plain('read', 'recent changes'),
  'sheetbase.attachment.read': (args) => ({
    verb: 'read',
    noun: 'the attached file',
    term: quoted(stringArg(args, 'file')),
  }),
  'sheetbase.measurement_table.query': (args) => ({
    verb: 'lookup',
    noun: `measurement table ${nameArg(args, 'table') ?? ''}`.trim(),
    ref: recordArg(args, 'record'),
    where: stringArg(args, 'where'),
    lists: true,
  }),
  'sheetbase.comments.read': about('read', 'comments on', 'record'),
  'sheetbase.files.read': (args) => ({
    verb: 'search',
    noun: 'files',
    term: quoted(stringArg(args, 'name', 'contains')),
    family: 'search',
    lists: true,
  }),
  'sheetbase.approvals.read': (args) => ({
    verb: 'lookup',
    noun: `${stringArg(args, 'state') ?? ''} approvals`.trim(),
    family: 'lookup',
  }),
  'sheetbase.pipeline_connections.list': lookupArea('pipeline connections'),
  'sheetbase.pipeline_remote.read': lookupArea('remote pipeline data'),
  'sheetbase.projects.read': lookupArea('projects'),
  'sheetbase.workspace.read': lookupArea('the workspace'),
  'sheetbase.backups.read': lookupArea('backups'),
  'sheetbase.term_lists.read': lookupArea('shared term lists'),
  'sheetbase.field_meaning.read': lookupArea('what fields mean'),
  'sheetbase.record_results.read': about('read', 'results of', 'record'),
  'sheetbase.study_results.read': about('read', 'results of', 'study'),
  'sheetbase.record.read': (args) => ({
    verb: 'read',
    noun: 'record',
    ref: recordArg(args, 'record'),
    refFromResult: true,
  }),
  'sheetbase.milestone_template.read': lookupArea('milestone templates'),
  'sheetbase.record_workflow.read': (args) => ({
    verb: 'read',
    noun: `the ${humane(stringArg(args, 'kind') ?? 'record')} workflow`,
  }),
  'sheetbase.bgtask.get': plain(
    'read',
    'a background task and what failed in it',
  ),
  'sheetbase.setup.export': plain('read', 'the lab setup file'),
  'sheetbase.setup.preview': plain('read', 'what a setup file would change'),
  'sheetbase.labmove.get': plain('read', 'how the lab move is going'),
  'sheetbase.plugin_setup.list': plain('read', 'which plugins bring a setup'),
  'sheetbase.plugin_trust.keys': plain(
    'read',
    'the keys trusted to sign plugins',
  ),
  'sheetbase.plugin_trust.read': plain('read', 'who signed the plugins'),
  'sheetbase.plugin_setup.preview': plain(
    'read',
    'what a plugin’s setup would change',
  ),
  'sheetbase.record_board.read': (args) => ({
    verb: 'read',
    noun: `${humane(stringArg(args, 'kind') ?? 'record')} records by status`,
  }),
  'sheetbase.assistant.created': plain('read', 'what the assistant made'),
  'sheetbase.analysis.run': (args) => ({
    verb: 'run',
    noun: `${stringArg(args, 'kind') ?? 'an'} analysis on dataset`,
    ref: recordArg(args, 'dataset'),
    refFromResult: true,
  }),
  'sheetbase.units.convert': (args) => ({
    verb: 'convert',
    noun: [
      stringArg(args, 'value'),
      stringArg(args, 'from'),
      'to',
      stringArg(args, 'to'),
    ]
      .filter(Boolean)
      .join(' '),
  }),
  'sheetbase.tools.find': (args) => ({
    verb: 'find',
    noun: 'a tool',
    term: quoted(stringArg(args, 'query')),
  }),
  'plugin.protocols-io.search': (args) => ({
    verb: 'search',
    noun: 'protocols.io',
    term: termOf(args),
    family: 'search',
    lists: true,
  }),
  'plugin.protocols-io.read': plain('read', 'a protocol on protocols.io'),
  'plugin.protocols-io.import': plain('read', 'a protocol on protocols.io'),
} satisfies Record<string, Spec>

const READ_STEPS = new Map<string, Spec>(Object.entries(READ_SPECS))

const proposalAction = (name: string): string => {
  const parts = name.split('.').slice(1)
  const action = humane(parts.at(-1) ?? '')
  const noun = humane(parts.slice(0, -1).join(' '))

  return noun ? `${action} ${noun}` : action
}

const PLUGIN_TOOL = /^plugin\.([^.]+)\.(.+)$/

export const READ_STEP_TOOLS: readonly string[] = [...READ_STEPS.keys()]

export { proposalAction }

export function stepWords(call: StepCall): StepWords {
  const args = argsOf(call.input)
  const spec = READ_STEPS.get(call.toolName)

  if (spec) {
    const words = spec(args)

    return words.refFromResult && !words.ref && call.refs?.[0]
      ? { ...words, ref: call.refs[0] }
      : words
  }

  const plugin = PLUGIN_TOOL.exec(call.toolName)

  if (plugin) {
    return {
      verb: 'use',
      noun: t('notebook.assistantPanel.step.pluginObject', {
        tool: humane(plugin[2]),
        plugin: humane(plugin[1]),
      }),
    }
  }

  return {
    verb: 'prepare',
    noun: t('notebook.assistantPanel.step.cardObject', {
      action: cardAction(call.toolName) ?? proposalAction(call.toolName),
    }),
    ref:
      recordArg(args, 'record', 'recordId', 'sample', 'experiment') ??
      call.refs?.[0],
  }
}

const verbWords = (verb: Verb) => ({
  past: t(`notebook.assistantPanel.step.verbs.${verb}.past`),
  ing: t(`notebook.assistantPanel.step.verbs.${verb}.ing`),
  base: t(`notebook.assistantPanel.step.verbs.${verb}.base`),
})

const objectOf = (words: StepWords): string =>
  words.ref ? `${words.noun} ${words.ref}` : words.noun

function objectWith(object: string, words: StepWords): string {
  if (words.term) {
    return t('notebook.assistantPanel.step.objectFor', {
      object,
      term: words.term,
    })
  }

  return words.where
    ? t('notebook.assistantPanel.step.objectWhere', {
        object,
        term: words.where,
      })
    : object
}

export function stepLine(words: StepWords, state: StepState): string {
  return t('notebook.assistantPanel.step.line', {
    verb: verbWords(words.verb)[state === 'running' ? 'ing' : 'past'],
    object: objectWith(objectOf(words), words),
  })
}

function reasonOf(error: string | undefined): string {
  const text = error?.trim().replace(/\.$/, '')

  if (!text) return t('notebook.assistantPanel.step.reasonFallback')

  return /^[A-Z][a-z]/.test(text)
    ? `${text.charAt(0).toLowerCase()}${text.slice(1)}`
    : text
}

export function failedLine(words: StepWords, error: string | undefined) {
  return t('notebook.assistantPanel.step.failed', {
    verb: verbWords(words.verb).base,
    object: objectWith(objectOf(words), words),
    reason: reasonOf(error),
  })
}

export function callLine(call: StepCall): string {
  const words = stepWords(call)

  return call.state === 'failed'
    ? failedLine(words, call.error)
    : stepLine(words, call.state)
}

const listFormat = new Intl.ListFormat('en-GB', {
  style: 'long',
  type: 'conjunction',
})

const list = (items: readonly string[]): string => listFormat.format(items)

const plural = (noun: string): string =>
  noun.endsWith('s') ? noun : `${noun}s`

const unique = (items: readonly string[]): string[] => [...new Set(items)]

export function mergedLine(steps: readonly StepWords[]): string {
  const first = steps.at(0)

  if (!first) return ''

  const byNoun = new Map<string, string[]>()

  for (const step of steps) {
    byNoun.set(step.noun, [
      ...(byNoun.get(step.noun) ?? []),
      ...(step.ref ? [step.ref] : []),
    ])
  }

  const objects = [...byNoun.entries()].map(([noun, refs]) => {
    const distinct = unique(refs)

    if (distinct.length === 0) return noun

    return `${distinct.length > 1 ? plural(noun) : noun} ${list(distinct)}`
  })

  const terms = unique(steps.flatMap((step) => (step.term ? [step.term] : [])))

  const wheres = unique(
    steps.flatMap((step) => (step.where ? [step.where] : [])),
  )

  const withTerms = (object: string): string => {
    if (terms.length > 0) {
      return t('notebook.assistantPanel.step.objectFor', {
        object,
        term: list(terms),
      })
    }

    return wheres.length > 0
      ? t('notebook.assistantPanel.step.objectWhere', {
          object,
          term: list(wheres),
        })
      : object
  }

  const line = t('notebook.assistantPanel.step.line', {
    verb: verbWords(first.verb).past,
    object: withTerms(list(objects)),
  })

  if (first.family !== 'search' && first.family !== 'lookup') return line

  return t('notebook.assistantPanel.step.merged', {
    line,
    count: t(`notebook.assistantPanel.step.mergedUnit.${first.family}`, {
      count: steps.length,
    }),
  })
}

export function sameFamily(a: StepWords, b: StepWords): boolean {
  return a.family !== undefined && a.family === b.family && a.verb === b.verb
}

export function foundLine(refs: readonly string[], shown = 4): string | null {
  if (refs.length === 0) return null

  const head = refs.slice(0, shown)

  return refs.length > shown
    ? t('notebook.assistantPanel.step.foundMore', {
        refs: head.join(', '),
        count: refs.length - shown,
      })
    : t('notebook.assistantPanel.step.found', { refs: list(head) })
}

export interface StepItem {
  calls: StepCall[]
  words: StepWords[]
}

export function isQuietFailure(call: StepCall): boolean {
  return call.state === 'failed' && READ_STEPS.has(call.toolName)
}

export function groupSteps(calls: readonly StepCall[]): StepItem[] {
  const items: StepItem[] = []

  for (const call of calls) {
    if (isQuietFailure(call)) continue
    const words = stepWords(call)
    const last = items.at(-1)
    const previous = last?.words.at(-1)

    const joins =
      call.state === 'done' &&
      last !== undefined &&
      previous !== undefined &&
      last.calls.every((earlier) => earlier.state === 'done') &&
      sameFamily(previous, words)

    if (joins) {
      last.calls.push(call)
      last.words.push(words)
    } else {
      items.push({ calls: [call], words: [words] })
    }
  }

  return items
}

export function itemLine(item: StepItem): string {
  const call = item.calls.at(0)
  const words = item.words.at(0)

  if (!call || !words) return ''

  return item.calls.length > 1 ? mergedLine(item.words) : callLine(call)
}
