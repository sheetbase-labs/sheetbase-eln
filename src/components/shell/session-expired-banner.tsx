import { useEffect, useRef } from 'react'

import { useLiveStatus } from '#/components/live/live-event-provider'
import { signInHrefFor, useSessionExpired } from '#/lib/session-expiry'
import { t } from '#/copy'
import { Banner } from '#/components/ui/alert'

export function SessionExpiredBanner({
  expired: expiredOverride,
  path,
}: {
  expired?: boolean
  path?: string
} = {}) {
  const stored = useSessionExpired()
  const live = useLiveStatus()

  const expired =
    expiredOverride ?? (stored || live.lastResetReason === 'session_expired')

  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const element = ref.current

    if (!expired || !element) return
    const root = document.documentElement

    const sync = () =>
      root.style.setProperty(
        '--session-banner-h',
        `${element.getBoundingClientRect().height}px`,
      )

    sync()

    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(sync)

    observer?.observe(element)

    return () => {
      observer?.disconnect()
      root.style.removeProperty('--session-banner-h')
    }
  }, [expired])

  if (!expired) return null

  const here =
    path ??
    (typeof window === 'undefined'
      ? '/'
      : `${window.location.pathname}${window.location.search}`)

  return (
    <div ref={ref} data-session-expired className="fixed inset-x-0 top-0 z-50">
      <Banner
        tone="warn"
        role="alert"
        className="px-4 text-fg md:px-6"
        action={
          <a className="font-medium" href={signInHrefFor(here)}>
            {t('settings.shell.sessionExpiredBanner.sign')}
          </a>
        }
      >
        <b className="font-semibold">
          {t('settings.shell.sessionExpiredBanner.sessionEnded')}
        </b>
        {t('settings.shell.sessionExpiredBanner.signAgainKeep')}
      </Banner>
    </div>
  )
}
