import type {
  FieldDefinition,
  FieldLogicalType,
  FieldRelationshipTarget,
} from './field-definition'

export type FieldEditorKind =
  | 'checkbox'
  | 'category-select'
  | 'number'
  | 'date'
  | 'datetime-local'
  | 'time'
  | 'duration'
  | 'well'
  | 'person-picker'
  | 'text'
  | 'record-picker'

export interface FieldEditorPresentation {
  kind: FieldEditorKind
  inputType: 'number' | 'date' | 'datetime-local' | 'time' | 'text' | null
  step?: '1' | 'any'
}

export interface FieldEditorPresentationOptions {
  relationshipTarget?: FieldRelationshipTarget['kind'] | null
}

export function fieldEditorPresentation(
  logicalType: FieldLogicalType,
  options?: FieldEditorPresentationOptions,
): FieldEditorPresentation {
  switch (logicalType) {
    case 'boolean':
      return { kind: 'checkbox', inputType: null }
    case 'category':
      return { kind: 'category-select', inputType: null }
    case 'integer':
      return { kind: 'number', inputType: 'number', step: '1' }
    case 'decimal':
      return { kind: 'number', inputType: 'number', step: 'any' }
    case 'date':
      return { kind: 'date', inputType: 'date' }
    case 'timestamp':
      return { kind: 'datetime-local', inputType: 'datetime-local' }
    case 'time':
      return { kind: 'time', inputType: 'time' }
    case 'duration':
      return { kind: 'duration', inputType: 'text' }
    case 'well':
      return { kind: 'well', inputType: 'text' }
    case 'person':
      return { kind: 'person-picker', inputType: null }
    case 'reference':
      if (options?.relationshipTarget === 'model') {
        return { kind: 'record-picker', inputType: 'text' }
      }

      return { kind: 'text', inputType: 'text' }
    case 'text':
      return { kind: 'text', inputType: 'text' }
  }
}

export function selectableFieldOptions(
  field: FieldDefinition,
  currentValue: string | boolean | null,
) {
  if (field.category?.kind !== 'embedded') return []

  return field.category.options.filter(
    (option) => option.lifecycle === 'active' || option.key === currentValue,
  )
}
