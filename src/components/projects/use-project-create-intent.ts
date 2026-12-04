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
      // react-doctor-disable-next-line react-doctor/no-adjust-state-on-prop-change -- `?new=true` is a one-shot command from the shell's New menu, not a mirrored prop: it opens this dialog once on arrival and is then dropped.
      setOpen(true)
    }

    lastRequested.current = requestedNow
  }, [requestedNow])

  useEffect(() => {
    // react-doctor-disable-next-line react-doctor/no-adjust-state-on-prop-change -- The cleared `?new=true` cannot close a dialog whose open state is local, so the landed project is the signal that the create finished.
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
