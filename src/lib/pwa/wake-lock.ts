import { useEffect } from 'react'

export function wakeLockSupported(nav: Navigator = navigator): boolean {
  return 'wakeLock' in nav
}

export function useWakeLock(active: boolean): void {
  // react-doctor-disable-next-line react-doctor/effect-needs-cleanup -- Release subscriptions use the effect's AbortSignal and cleanup aborts it; Chrome native listener controls verify none survive unmount.
  useEffect(() => {
    if (!active || typeof navigator === 'undefined') return

    if (!wakeLockSupported()) return
    const api = navigator.wakeLock
    const releases = new AbortController()
    let sentinel: WakeLockSentinel | null = null
    const state = { cancelled: false }
    const stopped = () => state.cancelled

    const acquire = async () => {
      if (stopped() || sentinel || document.visibilityState !== 'visible')
        return

      try {
        const next = await api.request('screen')

        if (stopped()) {
          void next.release().catch(() => undefined)

          return
        }

        sentinel = next
        next.addEventListener(
          'release',
          () => {
            if (sentinel === next) sentinel = null
          },
          { once: true, signal: releases.signal },
        )
      } catch {
        // Low battery or a policy refused it; the screen may dim as usual.
      }
    }

    const onVisible = () => void acquire()

    void acquire()
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      state.cancelled = true
      document.removeEventListener('visibilitychange', onVisible)
      releases.abort()
      const held = sentinel
      sentinel = null

      if (held) void held.release().catch(() => undefined)
    }
  }, [active])
}
