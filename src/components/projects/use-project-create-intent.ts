import { useState } from 'react'

export function useProjectCreateIntent({
  canCreate,
  requested,
  setSearch,
  createdProjectId = null,
}: {
  canCreate: boolean
  requested: boolean | undefined
  setSearch: (patch: { new?: boolean }) => void
  createdProjectId?: string | null
}) {
  const [localOpen, setLocalOpen] = useState(false)
  const [dismissed, setDismissed] = useState(false)

  return {
    open:
      canCreate &&
      (localOpen || !!requested) &&
      !dismissed &&
      (localOpen || !createdProjectId),
    close: () => {
      setDismissed(true)
      setLocalOpen(false)
      setSearch({ new: undefined })
    },
    request: () => {
      setDismissed(false)
      setLocalOpen(true)
      setSearch({ new: true })
    },
  }
}
