import * as React from 'react'

import { useDevFlag } from '#/lib/dev-flags'

export const CollaborationEnabledContext = React.createContext(false)

export function useCollaborationEnabled(): boolean {
  const deployed = React.useContext(CollaborationEnabledContext)

  const devOn = useDevFlag('collaboration')

  return deployed && devOn
}
