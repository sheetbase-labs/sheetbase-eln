import { useEffect, useRef, useState } from 'react'

import { toast } from '#/components/ui/sonner'
import { t } from '#/copy'

const SAVE_AFTER_MS = 700

export function useAutoSave<T>({
  draft,
  saved,
  equal,
  valid = true,
  save,
  restore,
  message,
}: {
  draft: T

  saved: T | undefined
  equal: (a: T, b: T) => boolean
  valid?: boolean

  save: (draft: T) => Promise<void>

  restore: (value: T) => void

  message?: string
}) {
  const [pending, setPending] = useState(false)
  const failed = useRef<T | null>(null)
  const done = useRef<T | null>(null)
  const undoing = useRef(false)
  const inFlight = useRef(false)

  const latest = useRef({ draft, saved, save, restore, message })

  useEffect(() => {
    latest.current = { draft, saved, save, restore, message }
  })

  const dirty = saved !== undefined && !equal(draft, saved)

  const run = useRef(async () => {
    const current = latest.current
    const next = current.draft
    const before = current.saved

    if (inFlight.current || before === undefined) return

    inFlight.current = true
    setPending(true)

    const wasUndo = undoing.current

    undoing.current = false

    try {
      await current.save(next)

      failed.current = null
      done.current = next

      toast(current.message ?? t('settings.page.savedToast'), {
        action: wasUndo
          ? undefined
          : {
              label: t('common.actions.undo'),
              onClick: () => {
                undoing.current = true
                current.restore(before)
              },
            },
      })
    } catch (error) {
      failed.current = next

      toast.error(
        error instanceof Error
          ? error.message
          : t('settings.page.couldNotSave'),
      )
    } finally {
      inFlight.current = false
      setPending(false)
    }
  })

  useEffect(() => {
    if (!dirty || !valid || pending) return

    if (draft === failed.current || draft === done.current) return

    const timer = setTimeout(() => void run.current(), SAVE_AFTER_MS)

    return () => clearTimeout(timer)
  }, [dirty, valid, pending, draft])

  const flush = useRef(false)

  useEffect(() => {
    flush.current =
      dirty &&
      valid &&
      !pending &&
      draft !== failed.current &&
      draft !== done.current
  })

  useEffect(
    () => () => {
      if (flush.current) void run.current()
    },
    [],
  )

  return { pending, dirty }
}
