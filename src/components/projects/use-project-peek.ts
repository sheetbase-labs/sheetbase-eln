import { useState } from 'react'

import type { ProjectRow } from './types'

export function useProjectPeek(rows: readonly ProjectRow[]) {
  const [peek, setPeek] = useState<string | null | false>(null)

  const peeked =
    peek === false ? null : (rows.find((p) => p.id === peek) ?? null)

  return { peeked, setPeek }
}
