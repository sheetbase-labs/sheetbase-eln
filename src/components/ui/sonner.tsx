import { useEffect, useSyncExternalStore } from 'react'
import { Toaster as Sonner } from 'sonner'

import { t } from '#/copy'
import { LONG_WAIT_MS, useRateLimitWaitUntil } from '#/lib/rate-limit-wait'
import { usePhone } from '#/lib/use-phone'
import { keyboardInset } from '#/lib/visible-area'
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

const OPEN_SHEET = '[data-slot="dialog-content"][data-open]'

const EDGE_GAP_PX = 16
const SHEET_GAP_PX = 12

// The top bar, a page's title and a two-line toast, with air between them.
const ROOM_ABOVE_SHEET_PX = 200

function subscribeToSheets(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange)
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-open'],
  })
  window.visualViewport?.addEventListener('resize', onChange)

  return () => {
    observer.disconnect()
    window.visualViewport?.removeEventListener('resize', onChange)
  }
}

/** A button that floats over the page's foot stays free to tap. */
function floatingButtonReach(): number {
  const button = document.querySelector<HTMLElement>('[data-keep-label].fixed')

  return button ? button.offsetHeight + SHEET_GAP_PX : 0
}

/**
 * How far up from the bottom of an open sheet a toast has to sit. Above the
 * whole sheet where the page's title stays clear, and above the sheet's own
 * buttons when it is too tall for that.
 */
function sheetReach(): number {
  const sheet = Array.from(
    document.querySelectorAll<HTMLElement>(OPEN_SHEET),
  ).at(-1)

  if (!sheet) return floatingButtonReach()

  // Offsets, not rectangles: the sheet is still sliding in when this is read.
  const { inset, accessory } = keyboardInset()
  const above = window.innerHeight - inset - accessory - sheet.offsetHeight

  if (above >= ROOM_ABOVE_SHEET_PX) return sheet.offsetHeight

  const footer = sheet.querySelector<HTMLElement>('[data-slot="dialog-footer"]')

  return footer ? sheet.offsetHeight - footer.offsetTop : 0
}

// On a phone a dialog is a sheet along the bottom edge, where toasts are.
function useSheetReach(): number {
  const phone = usePhone()
  const reach = useSyncExternalStore(subscribeToSheets, sheetReach, () => 0)

  return phone ? reach : 0
}

export function Toaster() {
  const reach = useSheetReach()

  return (
    <>
      <BusyNotice />
      <Sonner
        position="bottom-center"
        mobileOffset={{
          bottom:
            reach > 0
              ? `calc(var(--kb-lift, 0px) + ${reach + SHEET_GAP_PX}px)`
              : EDGE_GAP_PX,
        }}
        duration={6000}
        toastOptions={{
          unstyled: true,
          classNames: {
            toast:
              // Slides in solid: a slow fade shows a dark toast as grey first.
              '[transition:transform_300ms_var(--ease-drawer),opacity_80ms_linear,height_300ms_var(--ease-drawer)]! flex min-h-9 w-full max-w-full items-center gap-3 rounded-lg bg-inverse py-1.5 pl-3.5 pr-2 text-body text-inverse-foreground shadow-overlay before:size-[7px] before:shrink-0 before:rounded-full before:bg-success data-[type=error]:before:bg-danger data-[type=warning]:before:bg-warning data-[type=info]:before:bg-link [&_[data-icon]]:hidden data-[type=loading]:[&_[data-icon]]:flex data-[front=false]:[&>*]:opacity-0 data-[front=false]:data-[expanded=true]:[&>*]:opacity-100 [&_[data-content]]:min-w-0 [&_[data-content]]:flex-1 [&_[data-title]]:break-words [&_[data-description]]:break-words',
            actionButton:
              'h-6 shrink-0 cursor-pointer rounded-sm border-0 bg-transparent px-2 text-label font-semibold text-inverse-foreground hover:bg-inverse-foreground/20',
            closeButton: 'text-inverse-foreground',
          },
        }}
      />
    </>
  )
}
