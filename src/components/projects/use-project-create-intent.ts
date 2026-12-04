import { useEffect, useRef, useState } from 'react'

export function useProjectCreateIntent({
  canCreate,
  requested,
  createdProjectId,
  setSearch,
}: {
  canCreate: boolean
  requested: boolean | undefined
  createdProjectId: string | null
  setSearch: (patch: { new?: boolean }) => void
}) {
  const [open, setOpen] = useState(canCreate && !!requested)

  const requestedNow = canCreate && !!requested
  const lastRequested = useRef(requestedNow)

  useEffect(() => {
    if (requestedNow && !lastRequested.current) {
      setOpen(true)
    }

    lastRequested.current = requestedNow
  }, [requestedNow])

  useEffect(() => {
    if (createdProjectId) setOpen(false)
  }, [createdProjectId])

  return {
    open,

    close: () => {
      setOpen(false)

      if (requested) setSearch({ new: undefined })
    },
    request: () => {
      setOpen(true)
      setSearch({ new: true })
    },
  }
}
