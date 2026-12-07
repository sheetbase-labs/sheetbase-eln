import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'

import type { DataClient } from '#/lib/data-client'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  fetchModelFields,
  modelFieldValidationForServer,
} from '#/lib/model-fields'
import type {
  ModelFieldDefinition,
  ModelFieldLogicalType,
} from '#/lib/model-fields'
import { fetchAddedFieldValues } from '#/lib/built-in-models'
import type { BuiltInModel } from '#/lib/built-in-models'

export const builtInModelQueryKeys = {
  all: ['ui-port', 'built-in-model'] as const,
  fields: (key: string, includeRetired: boolean) =>
    [
      'ui-port',
      'built-in-model',
      'fields',
      key,
      includeRetired ? 'all' : 'active',
    ] as const,
  takenKeys: (key: string) =>
    ['ui-port', 'built-in-model', 'taken-keys', key] as const,
  values: (key: string, objectId: string) =>
    ['ui-port', 'built-in-model', 'values', key, objectId] as const,
}

export function useBuiltInModelFields(
  modelKey: string,
  { includeRetired = false, enabled = true } = {},
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: builtInModelQueryKeys.fields(modelKey, includeRetired),
    queryFn: () => fetchModelFields(client, modelKey, includeRetired),
    enabled: enabled && Boolean(modelKey),
    staleTime: 30_000,
  })
}

export function useAddedFieldValues(
  model: BuiltInModel | undefined,
  objectId: string,
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: builtInModelQueryKeys.values(model?.key ?? '', objectId),
    queryFn: () => fetchAddedFieldValues(client, model!, objectId),
    enabled: Boolean(model && objectId),
    staleTime: 15_000,
  })
}

export function useTakenFieldKeys(
  modelKey: string,
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: builtInModelQueryKeys.takenKeys(modelKey),
    queryFn: async () => {
      const [base, defined] = await Promise.all([
        client.list<{ field_key: string }>(
          'model_base_fields',
          `?model_key=eq.${encodeURIComponent(modelKey)}&select=field_key`,
        ),
        client.list<{ field_name: string }>(
          'record_field_definitions',
          `?kind=eq.${encodeURIComponent(modelKey)}&select=field_name`,
        ),
      ])

      return new Set([
        ...base.map((row) => row.field_key),
        ...defined.map((row) => row.field_name),
      ])
    },
    enabled: Boolean(modelKey),
    staleTime: 15_000,
  })
}

export interface FieldPlacement {
  section: string | null
  askOnCreate: boolean
  showInList: boolean
}

export interface NewBuiltInField extends FieldPlacement {
  workspaceId: string
  modelKey: string
  fieldName: string
  label: string
  description: string | null

  logicalType: ModelFieldLogicalType
  required: boolean
  defaultValue: ModelFieldDefinition['defaultValue']
  validation: ModelFieldDefinition['validation']
  unit: string | null
  options: Array<{ key: string; label: string }>
}

export async function createBuiltInModelField(
  client: DataClient,
  input: NewBuiltInField,
): Promise<ModelFieldDefinition['id']> {
  const created = await client.rpc<{ id: string }>(
    'create_and_activate_model_field',
    {
      p_workspace_id: input.workspaceId,
      p_model_key: input.modelKey,
      p_field_name: input.fieldName,
      p_label: input.label,
      p_logical_type: input.logicalType,
      p_nullable: !input.required,
      p_default_value: input.defaultValue ?? null,
      p_validation: modelFieldValidationForServer(input.validation),
      p_options: input.options,
      p_unit: input.unit ? { symbol: input.unit } : null,
      p_description: input.description,
    },
  )

  await updateBuiltInModelField(client, created.id, {
    section: input.section,
    askOnCreate: input.askOnCreate,
    showInList: input.showInList,
  })

  return created.id
}

export async function updateBuiltInModelField(
  client: DataClient,
  definitionId: string,
  patch: Partial<FieldPlacement> & {
    label?: string
    description?: string | null
  },
) {
  await client.rpc('update_model_field', {
    p_definition_id: definitionId,
    p_patch: patch,
  })
}

export async function retireBuiltInModelField(
  client: DataClient,
  definitionId: string,
) {
  await client.rpc('retire_model_field', { p_definition_id: definitionId })
}

export function describeFieldAuthoringError(cause: unknown): string {
  const parsed = z.object({ code: z.string() }).safeParse(cause)
  const code = parsed.success ? parsed.data.code : ''

  const message = cause instanceof Error ? cause.message : ''

  if (code === '42501')
    return 'Your workspace role can’t change fields. Ask a workspace owner, admin or steward.'

  if (message.includes('needs a default'))
    return 'Records already exist, so a required field needs a starting value to fill them with.'

  if (message.includes('locked records'))
    return 'Some signed records have no value for this field, so it can’t be required. Make it optional instead.'

  if (message.includes('category needs an active option'))
    return 'Add at least one choice.'

  if (code === 'SB082')
    return 'A subtype of this model already has a field with that name. Choose another name.'

  if (code === 'SB070' || message.includes('collision'))
    return 'That name is already used on this model. Choose another name.'

  if (code === 'SB071')
    return 'Some of these settings don’t fit together. Check the starting value and limits.'

  return message || 'Could not save the field.'
}

export async function addFieldChoice(
  client: DataClient,
  input: {
    definitionId: string
    key: string
    label: string
    displayOrder: number
  },
) {
  await client.rpc('create_model_field_option', {
    p_definition_id: input.definitionId,
    p_key: input.key,
    p_label: input.label,
    p_display_order: input.displayOrder,
  })
}

export async function updateFieldChoice(
  client: DataClient,
  input: { optionId: string; label: string; displayOrder: number },
) {
  await client.rpc('update_model_field_option', {
    p_option_id: input.optionId,
    p_label: input.label,
    p_display_order: input.displayOrder,
  })
}

export async function retireFieldChoice(client: DataClient, optionId: string) {
  await client.rpc('retire_model_field_option', { p_option_id: optionId })
}
