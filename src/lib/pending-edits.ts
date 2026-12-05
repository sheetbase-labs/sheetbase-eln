import { useEffect, useLayoutEffect, useRef } from 'react'

export interface PendingEdit {
  label: string

  paneId: string | null

  save: () => Promise<boolean>

  discard: () => void
}

const edits = new Set<PendingEdit>()
let checkingLeave = false

export function pendingEditsFor(paneId: string | null): PendingEdit[] {
  return [...edits].filter((edit) => edit.paneId === paneId)
}

export function isCheckingLeave() {
  return checkingLeave
}

export function runLeaveCheck(): boolean {
  checkingLeave = true

  try {
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)

    return !event.defaultPrevented
  } finally {
    checkingLeave = false
  }
}

export function usePendingEdit(options: {
  dirty: boolean
  label: string
  paneId: string | null
  save: () => Promise<boolean>
  discard: () => void
}) {
  const latest = useRef(options)

  useLayoutEffect(() => {
    latest.current = options
  })

  const { dirty, paneId, label } = options
  useEffect(() => {
    if (!dirty) return

    const edit: PendingEdit = {
      label,
      paneId,
      save: () => latest.current.save(),
      discard: () => latest.current.discard(),
    }

    edits.add(edit)

    const guard = (event: BeforeUnloadEvent) => {
      if (checkingLeave) return
      event.preventDefault()
      event.returnValue = ''
    }

    window.addEventListener('beforeunload', guard)

    return () => {
      edits.delete(edit)
      window.removeEventListener('beforeunload', guard)
    }
  }, [dirty, paneId, label])
}

export function registerPendingEditForTest(edit: PendingEdit) {
  edits.add(edit)

  return () => {
    edits.delete(edit)
  }
}
