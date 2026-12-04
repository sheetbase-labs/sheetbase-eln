import { useSyncExternalStore } from 'react'

import { currentPlatform } from '#/lib/shortcuts'
import type { Platform } from '#/lib/shortcuts'

const subscribe = () => () => {}

export function usePlatform(): Platform {
  return useSyncExternalStore(subscribe, currentPlatform, () => 'other')
}
