import { useQuery } from '@tanstack/react-query'

import {
  fetchWorkspaceGeneral,
  workspaceGeneralQueryKey,
} from '#/lib/workspace-general'

export function useWorkspaceNumberFormat(): 'decimal' | 'scientific' {
  const general = useQuery({
    queryKey: workspaceGeneralQueryKey,
    queryFn: () => fetchWorkspaceGeneral(),
  })

  return general.data?.numberFormat ?? 'decimal'
}
