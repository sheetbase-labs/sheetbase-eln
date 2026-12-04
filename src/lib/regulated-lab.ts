import { useQuery } from '@tanstack/react-query'

import {
  fetchWorkspaceGeneral,
  workspaceGeneralQueryKey,
} from './workspace-general'

export interface RegulatedLabStatus {
  regulated: boolean
  loaded: boolean
}

export function useRegulatedLab(
  workspaceId: string | undefined,
): RegulatedLabStatus {
  const general = useQuery({
    queryKey: workspaceGeneralQueryKey,
    queryFn: () => fetchWorkspaceGeneral(),
    enabled: Boolean(workspaceId),
  })

  return {
    regulated: general.data?.regulatedLab ?? false,
    loaded: general.isSuccess,
  }
}
