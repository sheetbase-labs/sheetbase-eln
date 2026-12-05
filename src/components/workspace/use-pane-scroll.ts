import { useCallback, useEffect, useRef } from 'react'
import type { RefObject, UIEvent } from 'react'

export interface PaneScroll {
  onScrollCapture: (event: UIEvent<HTMLElement>) => void
  onWheelCapture: () => void
  onTouchStartCapture: () => void
  onTouchMoveCapture: () => void
  onTouchEndCapture: () => void
  onKeyDownCapture: () => void
  onPointerDownCapture: () => void
}

const SETTLE_MS = 2500

const FIND_MS = 10_000

const left = new Map<string, Map<string, number>>()

const INPUT_MS = 1500

export function resetPaneScroll(): void {
  left.clear()
}

function twinsOf(root: HTMLElement, classes: string): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>('*')).filter(
    (el) => el.className === classes,
  )
}

function nameOf(root: HTMLElement, el: HTMLElement): string {
  return `${el.className}#${twinsOf(root, el.className).indexOf(el)}`
}

export function usePaneScroll(
  rootRef: RefObject<HTMLElement | null>,
  pageKey: string,
): PaneScroll {
  const remembering = useRef(true)
  const lastInput = useRef(Number.NEGATIVE_INFINITY)

  const mark = useCallback(() => {
    lastInput.current = performance.now()
  }, [])

  const onScrollCapture = useCallback(
    (event: UIEvent<HTMLElement>) => {
      const root = rootRef.current
      const target = event.target

      if (!root || !(target instanceof HTMLElement) || !remembering.current)
        return
      const page = left.get(pageKey) ?? new Map<string, number>()

      const name = nameOf(root, target)

      const byPerson = performance.now() - lastInput.current < INPUT_MS

      if (target.scrollTop === 0 && !byPerson) return
      page.set(name, target.scrollTop)
      left.set(pageKey, page)
    },
    [rootRef, pageKey],
  )

  useEffect(() => {
    const root = rootRef.current
    const page = left.get(pageKey)

    if (!root || !page || page.size === 0) return
    const started = performance.now()
    let frame = 0
    let touched = false
    const stop = () => (touched = true)

    root.addEventListener('wheel', stop, { passive: true })
    root.addEventListener('touchstart', stop, { passive: true })
    root.addEventListener('keydown', stop)
    remembering.current = false

    let restoredAt: number | undefined

    const tick = () => {
      for (const [name, top] of page) {
        const cut = name.lastIndexOf('#')

        const el: HTMLElement | undefined = twinsOf(
          root,
          name.slice(0, cut),
        ).at(Number(name.slice(cut + 1)))

        if (el && el.scrollHeight - el.clientHeight >= top - 1) {
          restoredAt ??= performance.now()

          if (Math.abs(el.scrollTop - top) > 1) el.scrollTop = top
        }
      }

      const now = performance.now()

      const holding =
        restoredAt === undefined
          ? now - started < FIND_MS
          : now - restoredAt < SETTLE_MS

      if (!touched && holding) frame = requestAnimationFrame(tick)
      else remembering.current = true
    }

    frame = requestAnimationFrame(tick)

    return () => {
      cancelAnimationFrame(frame)
      remembering.current = true
      root.removeEventListener('wheel', stop)
      root.removeEventListener('touchstart', stop)
      root.removeEventListener('keydown', stop)
    }
  }, [rootRef, pageKey])

  return {
    onScrollCapture,
    onWheelCapture: mark,
    onTouchStartCapture: mark,
    onTouchMoveCapture: mark,
    onTouchEndCapture: mark,
    onKeyDownCapture: mark,
    onPointerDownCapture: mark,
  }
}
