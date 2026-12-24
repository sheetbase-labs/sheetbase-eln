import { useEffect } from 'react'
import { Toaster as Sonner } from 'sonner'

import { t } from '#/copy'
import { LONG_WAIT_MS, useRateLimitWaitUntil } from '#/lib/rate-limit-wait'
import { toast } from './toast'

export { toast } from './toast'

const BUSY_TOAST = 'rate-limit-wait'

function BusyNotice() {
  const until = useRateLimitWaitUntil()

  useEffect(() => {
    if (until === null) {
      toast.dismiss(BUSY_TOAST)

      return
    }

    const wait = until - Date.now()

    if (wait < LONG_WAIT_MS) return

    toast.message(
      t('common.busy.waiting', { seconds: Math.ceil(wait / 1000) }),
      { id: BUSY_TOAST, duration: Number.POSITIVE_INFINITY },
    )
  }, [until])

  return null
}

export function Toaster() {
  return (
    <>
      <BusyNotice />
      <Sonner
        position="bottom-center"
        duration={6000}
        toastOptions={{
          unstyled: true,
          classNames: {
            toast:
              'flex min-h-9 items-center gap-3 whitespace-nowrap rounded-lg bg-inverse py-1.5 pl-3.5 pr-2 text-body text-inverse-foreground shadow-overlay before:size-[7px] before:shrink-0 before:rounded-full before:bg-success data-[type=error]:before:bg-danger',
            actionButton:
              'h-6 cursor-pointer rounded-sm border-0 bg-transparent px-2 text-label font-semibold text-inverse-foreground hover:bg-inverse-foreground/20',
            closeButton: 'text-inverse-foreground',
          },
        }}
      />
    </>
  )
}
