import { useQuery } from '@tanstack/react-query'

import {
  fetchWorkspaceGeneral,
  workspaceGeneralQueryKey,
} from '#/lib/workspace-general'

/**
 * How this workspace writes large and small numbers, `decimal` until the
 * setting has loaded. Every screen that shows a stored number reads it here,
 * so a number reads the same in a table, a grid and an inspector.
 */
export function useWorkspaceNumberFormat(): 'decimal' | 'scientific' {
  const general = useQuery({
    queryKey: workspaceGeneralQueryKey,
    queryFn: () => fetchWorkspaceGeneral(),
  })

  return general.data?.numberFormat ?? 'decimal'
}
