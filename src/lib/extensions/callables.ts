import type { ExtensionManifest } from './manifest'
import type { ExtensionOperationDeclaration, ExtensionField } from './points'

export const CALLABLE_POINTS = [
  'operations',
  'calculators',
  'pipeline-steps',
  'publishers',
  'record-actions',
] as const

export type CallablePoint = (typeof CALLABLE_POINTS)[number]

export function isCallablePoint(value: string): value is CallablePoint {
  return CALLABLE_POINTS.some((point) => point === value)
}

export type CallableRunKind = 'operation' | 'step' | 'publish' | 'place'

export interface CallableItem {
  point: CallablePoint
  id: string

  declaration: ExtensionOperationDeclaration
  runKind: CallableRunKind

  tableNames: string[]
}

export const STEP_OUTPUT_NAME = 'rows'

export function callableItems(manifest: ExtensionManifest): CallableItem[] {
  const out: CallableItem[] = []

  for (const declaration of manifest.contributions.operations ?? []) {
    out.push({
      point: 'operations',
      id: declaration.id,
      declaration,
      runKind: 'operation',
      tableNames: [],
    })
  }

  for (const calc of manifest.contributions.calculators ?? []) {
    out.push({
      point: 'calculators',
      id: calc.id,
      declaration: {
        id: calc.id,
        title: calc.title,
        description: calc.description,
        access: 'read',
        inputs: calc.inputs,
        outputs: calc.outputs,
        runner: calc.runner,
      },
      runKind: 'operation',
      tableNames: [],
    })
  }

  for (const step of manifest.contributions['pipeline-steps'] ?? []) {
    const tables: ExtensionField[] = step.tables.map((table) => ({
      name: table.name,
      type: 'json',
      required: table.required,
      description: `Rows of ${table.label}: a list of objects, one per row.`,
    }))

    out.push({
      point: 'pipeline-steps',
      id: step.id,
      declaration: {
        id: step.id,
        title: step.title,
        description:
          step.description ??
          `Takes ${step.tables.map((t) => t.label).join(' and ')} and gives back a table.`,
        access: 'read',
        inputs: [...tables, ...step.parameters],
        outputs: [
          {
            name: STEP_OUTPUT_NAME,
            type: 'json',
            required: true,
            description: `The table this step makes: ${step.result.columns.map((c) => c.name).join(', ')}.`,
          },
        ],
        runner: step.runner,
      },
      runKind: 'step',
      tableNames: step.tables.map((table) => table.name),
    })
  }

  for (const publisher of manifest.contributions.publishers ?? []) {
    out.push({
      point: 'publishers',
      id: publisher.id,
      declaration: {
        id: publisher.id,
        title: publisher.title,
        description: publisher.description || publisher.title,
        access: 'write',
        inputs: [
          {
            name: PUBLISHER_ROWS,
            type: 'json',
            required: true,
            description:
              'The rows to send: a list of objects, one per row, keyed by column name.',
          },
          {
            name: PUBLISHER_NAME,
            type: 'text',
            required: false,
            description: 'What is being sent, such as the dataset’s title.',
          },
          ...publisher.parameters,
        ],
        outputs: [
          { name: 'message', type: 'text', required: true },
          { name: 'link', type: 'text', required: false },
          { name: 'requests', type: 'integer', required: true },
        ],
        runner: publisher.runner,
      },
      runKind: 'publish',

      tableNames: [PUBLISHER_ROWS],
    })
  }

  for (const action of manifest.contributions['record-actions'] ?? []) {
    out.push({
      point: 'record-actions',
      id: action.id,
      declaration: {
        id: action.id,
        title: action.title,
        description: action.description,
        access: 'read',
        inputs: [
          {
            name: PLACE_RECORD_ID,
            type: 'text',
            required: true,
            description: 'The id of the record to run this on.',
          },
        ],
        outputs: [
          { name: 'message', type: 'text', required: false },
          { name: 'filename', type: 'text', required: false },
          { name: 'file_text', type: 'text', required: false },
        ],
        runner: action.runner,
      },
      runKind: 'place',
      tableNames: [],
    })
  }

  return out
}

export const PLACE_RECORD_ID = 'record_id'
export const PUBLISHER_ROWS = 'rows'
export const PUBLISHER_NAME = 'name'

export function findCallable(
  manifest: ExtensionManifest,
  id: string,
): CallableItem | undefined {
  return callableItems(manifest).find((item) => item.id === id)
}
