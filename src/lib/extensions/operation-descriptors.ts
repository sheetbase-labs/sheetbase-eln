import type {
  OperationDescriptor,
  OperationInput,
  OperationInputType,
} from '../operations/descriptor'
import { callableItems } from './callables'
import type { ExtensionManifest } from './manifest'
import { pluginOperationName } from './points'
import type { ExtensionField, ExtensionFieldType } from './points'

const INPUT_TYPES: Record<ExtensionFieldType, OperationInputType> = {
  text: 'text',
  number: 'num',
  integer: 'int',
  boolean: 'bool',
  date: 'date',
  json: 'json',
}

export const fieldToInput = (field: ExtensionField): OperationInput => {
  const input: OperationInput = {
    name: field.name,
    type: INPUT_TYPES[field.type],
    required: field.required,
    nullable: !field.required,
  }

  if (field.description) input.description = field.description

  return input
}

export function pluginOperationDescriptors(
  key: string,
  manifest: ExtensionManifest,
  options: { pluginName?: string } = {},
): OperationDescriptor[] {
  const source = `plugin:${key}`
  const pluginName = options.pluginName ?? manifest.name

  return callableItems(manifest).map(({ declaration: operation }) => {
    const name = pluginOperationName(key, operation.id)

    return {
      name,
      label: operation.title,
      description: `${operation.description} (from the ${pluginName} plugin.)`,
      kind: operation.access,
      scope: operation.access === 'read' ? 'lab:read' : 'lab:write',
      inputs: operation.inputs.map(fieldToInput),
      result: 'json',

      api: 'elsewhere',
      assistant: {
        tool: name,
        presentation: operation.access === 'read' ? 'answer' : 'card',
        vocabulary: operation.access === 'read' ? 'read' : 'propose',
      },
      pipeline: { label: operation.title },
      source,
    } satisfies OperationDescriptor
  })
}
