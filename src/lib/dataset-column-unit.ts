import type { DataClient } from './data-client'

export function quantityForUnit(unit: string) {
  return { kind: 'quantity', symbol: unit, dimension: unit, storageUnit: unit }
}

export interface SetColumnUnitInput {
  datasetId: string

  fieldKey: string
  unit: string

  reason: string
}

export interface SetColumnUnitResult {
  schemaVersion: number
  clearedFlags: number
}

export function setDatasetColumnUnit(
  client: DataClient,
  input: SetColumnUnitInput,
): Promise<SetColumnUnitResult> {
  return client.rpc('set_dataset_column_unit', {
    p_dataset_id: input.datasetId,
    p_field_key: input.fieldKey,
    p_unit: input.unit,
    p_reason: input.reason,
  })
}
