import { useQuery } from '@tanstack/react-query'

import type { DataClient } from './data-client'
import { fetchStorageUnitTypes, storageUnitTypeKeys } from './storage-locations'
import type { UnitTypeOption } from './storage-locations'

// The built-in storage unit types plus the ones the workspace added.
export function useStorageUnitTypes(
  client: DataClient,
  workspaceId: string,
): UnitTypeOption[] {
  const types = useQuery({
    queryKey: storageUnitTypeKeys.all(workspaceId),
    queryFn: () => fetchStorageUnitTypes(client),
    enabled: Boolean(workspaceId),
  })

  return types.data ?? []
}
