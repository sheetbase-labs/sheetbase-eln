import { useRef } from 'react'
import { useRouter } from '@tanstack/react-router'

import { SEARCH_SETTLE_MS, useSettledValue } from './settled-value'

/**
 * A search box whose text goes into the address once typing stops. Opening a
 * record before then wins: writing the address late would cancel the open and
 * leave the person on the list.
 */
export function useListSearch(q: string, onSearch?: (next: string) => void) {
  // SAFETY: useRouter({ warn: false }) returns null outside a mounted router.
  const router = useRouter({ warn: false }) as ReturnType<
    typeof useRouter
  > | null

  const typedAt = useRef<string | undefined>(undefined)
  const here = () => router?.history.location.pathname

  const { value, setValue } = useSettledValue(q, SEARCH_SETTLE_MS, (next) => {
    if (here() === typedAt.current) onSearch?.(next)
  })

  return {
    value,
    setValue: (next: string) => {
      typedAt.current = here()
      setValue(next)
    },
  }
}
