import type { DataClient } from '#/lib/data-client'

import type { FeatureActionResult } from '../define'
import type { VocabularyAction } from './cards'

export async function runVocabularyAction(
  client: DataClient,
  action: VocabularyAction,
): Promise<FeatureActionResult | undefined> {
  switch (action.kind) {
    case 'unit.create':
      await client.rpc('create_workspace_unit', {
        p_symbol: action.symbol,
        p_dimension: action.dimension,
        p_factor: action.factor,
        p_aliases: action.aliases,
        p_ucum: action.ucum ?? null,
      })

      return { openHref: '/settings/lab/units' }
    case 'unit.update':
      await client.rpc('update_workspace_unit', {
        p_unit_id: action.unitId,
        ...action.fields,
      })

      return { openHref: '/settings/lab/units' }
    case 'unit.delete':
      await client.rpc('delete_workspace_unit', { p_unit_id: action.unitId })

      return { openHref: '/settings/lab/units' }
    case 'storage_unit_type.create':
      await client.rpc('create_storage_unit_type', {
        p_key: action.key,
        p_label: action.label,
      })

      return { openHref: '/settings/lab/storage' }
    case 'storage_unit_type.rename':
      await client.rpc('rename_storage_unit_type', {
        p_type_id: action.typeId,
        p_label: action.label,
      })

      return { openHref: '/settings/lab/storage' }
    case 'storage_unit_type.delete':
      await client.rpc('delete_storage_unit_type', {
        p_type_id: action.typeId,
      })

      return { openHref: '/settings/lab/storage' }
  }
}
