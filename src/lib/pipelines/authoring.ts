import {
  DEFAULT_SQL_STATEMENT,
  isStarterStatement,
  pythonSkeleton,
} from './python'
import type { PythonContract, SkeletonOptions } from './python'
import type {
  ParameterType,
  PipelineParameter,
  PipelineStepConfirm,
} from './config'
import type { PipelineViewStep as PipelineStep } from './config-view'

function uniqueName(base: string, taken: string[]): string {
  let n = taken.length + 1
  const names = new Set(taken)

  while (names.has(`${base}_${n}`)) n += 1

  return `${base}_${n}`
}

export function addParameter(list: PipelineParameter[]): PipelineParameter[] {
  return [
    ...list,
    {
      name: uniqueName(
        'parameter',
        list.map((p) => p.name),
      ),
      type: 'text',
      required: false,
    },
  ]
}

export function parseDefault(
  type: ParameterType,
  text: string,
): string | number | boolean | undefined {
  const trimmed = text.trim()

  if (!trimmed) return undefined

  switch (type) {
    case 'integer': {
      const n = Number(trimmed)

      return Number.isInteger(n) ? n : undefined
    }

    case 'decimal': {
      const n = Number(trimmed)

      return Number.isFinite(n) ? n : undefined
    }

    case 'boolean':
      return trimmed === 'true' ? true : trimmed === 'false' ? false : undefined
    default:
      return trimmed
  }
}

export function updateParameter(
  list: PipelineParameter[],
  index: number,
  patch: Partial<PipelineParameter>,
): PipelineParameter[] {
  return list.map((parameter, position) => {
    if (position !== index) return parameter
    const next = { ...parameter, ...patch }

    if (next.required || patch.type !== undefined) delete next.default

    if (next.default === undefined) delete next.default

    return next
  })
}

export function removeParameter(
  list: PipelineParameter[],
  index: number,
): PipelineParameter[] {
  return list.filter((_, position) => position !== index)
}

export function addStep(list: PipelineStep[]): PipelineStep[] {
  return [
    ...list,
    {
      name: uniqueName(
        'step',
        list.map((s) => s.name),
      ),
      language: 'sql',
      statement: DEFAULT_SQL_STATEMENT,
    },
  ]
}

export function setStepLanguage(
  list: PipelineStep[],
  index: number,
  language: PipelineStep['language'],
  context: Omit<SkeletonOptions, 'contract'> = { inputs: [], parameters: [] },
): PipelineStep[] {
  return list.map((step, position) => {
    if (position !== index || step.language === language) return step

    if (language === 'plugin' || language === 'web_call') {
      const { contract: _contract, ...rest } = step

      return { ...rest, language, statement: '' }
    }

    const { contract, plugin: _plugin, ...rest } = step

    const next: PipelineStep = {
      ...rest,
      language,
      statement: statementForLanguage(
        step.statement,
        language,
        { ...context, contract },
        DEFAULT_SQL_STATEMENT,
      ),
    }

    if (language === 'python' && contract) next.contract = contract

    return next
  })
}

export function setStepPlugin(
  list: PipelineStep[],
  index: number,
  plugin: PipelineStep['plugin'],
): PipelineStep[] {
  return list.map((step, position) => {
    if (position !== index) return step
    const { plugin: _previous, ...rest } = step

    return plugin ? { ...rest, plugin } : rest
  })
}

export function statementForLanguage(
  statement: string,
  language: 'sql' | 'python',
  context: SkeletonOptions,
  sqlStarter = '',
): string {
  if (!isStarterStatement(statement)) return statement

  return language === 'python' ? pythonSkeleton(context) : sqlStarter
}

export function updateStep(
  list: PipelineStep[],
  index: number,
  patch: Partial<PipelineStep>,
): PipelineStep[] {
  const renamed = patch.name !== undefined ? list[index].name : null
  const newName = patch.name

  return list.map((step, position) => {
    if (position === index) return { ...step, ...patch }

    if (
      renamed &&
      newName !== undefined &&
      step.confirm?.skipSteps?.includes(renamed)
    ) {
      return {
        ...step,
        confirm: {
          ...step.confirm,
          skipSteps: step.confirm.skipSteps.map((n) =>
            n === renamed ? newName : n,
          ),
        },
      }
    }

    return step
  })
}

export function setStepContract(
  list: PipelineStep[],
  index: number,
  contract: PythonContract | undefined,
): PipelineStep[] {
  return list.map((step, position) => {
    if (position !== index) return step
    const { contract: _old, ...rest } = step

    return contract ? { ...rest, contract } : rest
  })
}

export function moveStep(
  list: PipelineStep[],
  index: number,
  direction: -1 | 1,
): PipelineStep[] {
  const target = index + direction

  if (target < 0 || target >= list.length) return list

  const next = [...list]

  ;[next[index], next[target]] = [next[target], next[index]]

  return next
}

export function removeStep(
  list: PipelineStep[],
  index: number,
): PipelineStep[] {
  const name = list[index].name

  return list.flatMap((step, position) => {
    if (position === index) return []

    if (!step.confirm?.skipSteps?.includes(name)) return [step]

    return [
      {
        ...step,
        confirm: {
          ...step.confirm,
          skipSteps: step.confirm.skipSteps.filter((n) => n !== name),
        },
      },
    ]
  })
}

export function defaultConfirm(askedUserIds: string[]): PipelineStepConfirm {
  return {
    fields: [{ key: 'note', label: 'Note', type: 'text', required: false }],
    askedUserIds,
    noAnswer: 'reask',
    expiresHours: 24,
  }
}

export function setStepConfirm(
  list: PipelineStep[],
  index: number,
  confirm: PipelineStepConfirm | undefined,
): PipelineStep[] {
  return list.map((step, position) => {
    if (position !== index) return step
    const { confirm: _old, ...rest } = step

    return confirm ? { ...rest, confirm } : rest
  })
}

export function setConfirmPatch(
  list: PipelineStep[],
  index: number,
  patch: Partial<PipelineStepConfirm>,
): PipelineStep[] {
  const confirm = list[index].confirm

  if (!confirm) return list

  return setStepConfirm(list, index, { ...confirm, ...patch })
}

export function suggestPipelineKey(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')

  if (!slug) return ''
  const lettered = /^[a-z]/.test(slug) ? slug : `p_${slug}`

  return lettered.slice(0, 60).replace(/_+$/, '')
}

export function columnForField(
  mapping: Record<string, string> | null | undefined,
  fieldKey: string,
): string {
  for (const [column, target] of Object.entries(mapping ?? {})) {
    if (target === fieldKey) return column
  }

  return ''
}

export function setFieldColumn(
  mapping: Record<string, string> | null | undefined,
  fieldKey: string,
  column: string,
): Record<string, string> | null {
  const next: Record<string, string> = {}

  for (const [existing, target] of Object.entries(mapping ?? {})) {
    if (target !== fieldKey) next[existing] = target
  }

  const trimmed = column.trim()

  if (trimmed && trimmed !== fieldKey) next[trimmed] = fieldKey

  return Object.keys(next).length ? next : null
}

export interface OutputFit {
  missing: string[]

  unmatched: string[]
}

export function checkOutputFit(
  fields: ReadonlyArray<{ key: string; required: boolean }>,
  mapping: Record<string, string> | null | undefined,
  resultColumns: readonly string[],
): OutputFit {
  const keys = new Set(fields.map((f) => f.key))
  const fed = new Set<string>()
  const unmatched: string[] = []

  for (const column of resultColumns) {
    const target = mapping?.[column] ?? column

    if (keys.has(target)) fed.add(target)
    else unmatched.push(column)
  }

  return {
    missing: fields.flatMap((f) =>
      f.required && !fed.has(f.key) ? [f.key] : [],
    ),
    unmatched,
  }
}
