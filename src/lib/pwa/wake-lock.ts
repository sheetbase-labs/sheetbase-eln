import { useEffect } from 'react'

export function wakeLockSupported(nav: Navigator = navigator): boolean {
  return 'wakeLock' in nav
}

function watchRelease(
  target: WakeLockSentinel,
  onRelease: () => void,
): () => void {
  const controller = new AbortController()

  target.addEventListener('release', onRelease, {
    once: true,
    signal: controller.signal,
  })

  return () => controller.abort()
}

export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || typeof navigator === 'undefined') return

    if (!wakeLockSupported()) return
    const api = navigator.wakeLock
    let sentinel: WakeLockSentinel | null = null
    let releaseTarget: WakeLockSentinel | null = null
    let stopWatching: (() => void) | null = null
    const state = { cancelled: false }
    const stopped = () => state.cancelled

    const onRelease = () => {
      if (sentinel === releaseTarget) sentinel = null
      releaseTarget = null
    }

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
        releaseTarget = next
        stopWatching = watchRelease(next, onRelease)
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
      stopWatching?.()
      stopWatching = null
      releaseTarget = null
      const held = sentinel
      sentinel = null

      if (held) void held.release().catch(() => undefined)
    }
  }, [active])
}
