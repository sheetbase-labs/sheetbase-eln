import { useEffect, useSyncExternalStore } from 'react'
import { Toaster as Sonner } from 'sonner'

import { t } from '#/copy'
import { LONG_WAIT_MS, useRateLimitWaitUntil } from '#/lib/rate-limit-wait'
import { usePhone } from '#/lib/use-phone'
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

// On a phone a dialog is a sheet along the bottom edge, where its buttons are,
// so toasts move to the top while one is open instead of covering them.
const OPEN_SHEET = '[data-slot="dialog-content"][data-open]'

function subscribeToSheets(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange)
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-open'],
  })

  return () => observer.disconnect()
}

function useSheetOpen(): boolean {
  const phone = usePhone()

  const open = useSyncExternalStore(
    subscribeToSheets,
    () => document.querySelector(OPEN_SHEET) !== null,
    () => false,
  )

  return phone && open
}

export function Toaster() {
  const sheetOpen = useSheetOpen()

  return (
    <>
      <BusyNotice />
      <Sonner
        position={sheetOpen ? 'top-center' : 'bottom-center'}
        mobileOffset={{
          top: 'calc(env(safe-area-inset-top) + 12px)',
          bottom: 16,
        }}
        duration={6000}
        toastOptions={{
          unstyled: true,
          classNames: {
            toast:
              'flex min-h-9 w-full max-w-full items-center gap-3 rounded-lg bg-inverse py-1.5 pl-3.5 pr-2 text-body text-inverse-foreground shadow-overlay before:size-[7px] before:shrink-0 before:rounded-full before:bg-success data-[type=error]:before:bg-danger data-[type=warning]:before:bg-warning data-[type=info]:before:bg-link [&_[data-icon]]:hidden data-[type=loading]:[&_[data-icon]]:flex data-[front=false]:[&>*]:opacity-0 data-[front=false]:data-[expanded=true]:[&>*]:opacity-100 [&_[data-content]]:min-w-0 [&_[data-content]]:flex-1 [&_[data-title]]:break-words [&_[data-description]]:break-words',
            actionButton:
              'h-6 shrink-0 cursor-pointer rounded-sm border-0 bg-transparent px-2 text-label font-semibold text-inverse-foreground hover:bg-inverse-foreground/20',
            closeButton: 'text-inverse-foreground',
          },
        }}
      />
    </>
  )
}
