import { useEffect, useState } from 'react'

export interface VisibleArea {
  top: number
  bottom: number
  left: number
  right: number
}

export const IOS_ACCESSORY_BAR_PX = 56

export const KEYBOARD_OPEN_PX = 100

export function isIos(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent

  return (
    /iPhone|iPad|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  )
}

export interface KeyboardInset {
  inset: number
  accessory: number
}

export function keyboardInset(): KeyboardInset {
  const viewport = typeof window === 'undefined' ? null : window.visualViewport

  if (!viewport) return { inset: 0, accessory: 0 }

  const inset = Math.max(
    0,
    window.innerHeight - viewport.height - viewport.offsetTop,
  )

  const open = inset > KEYBOARD_OPEN_PX

  return {
    inset,
    accessory: open && isIos() ? IOS_ACCESSORY_BAR_PX : 0,
  }
}

let probe: HTMLDivElement | null = null

export function safeAreaInsets(): VisibleArea {
  if (typeof document === 'undefined')
    return { top: 0, bottom: 0, left: 0, right: 0 }

  if (!probe || !probe.isConnected) {
    probe = document.createElement('div')
    probe.setAttribute('aria-hidden', 'true')
    probe.style.cssText =
      'position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
      'padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)'
    document.body.appendChild(probe)
  }

  const style = getComputedStyle(probe)

  return {
    top: parseFloat(style.paddingTop) || 0,
    right: parseFloat(style.paddingRight) || 0,
    bottom: parseFloat(style.paddingBottom) || 0,
    left: parseFloat(style.paddingLeft) || 0,
  }
}

export function readVisibleArea(): VisibleArea {
  if (typeof window === 'undefined')
    return { top: 0, bottom: 0, left: 0, right: 0 }
  const viewport = window.visualViewport
  const safe = safeAreaInsets()
  const offsetTop = viewport?.offsetTop ?? 0
  const offsetLeft = viewport?.offsetLeft ?? 0
  const height = viewport?.height ?? window.innerHeight
  const width = viewport?.width ?? document.documentElement.clientWidth
  const { inset, accessory } = keyboardInset()

  const bottomInset = inset > KEYBOARD_OPEN_PX ? accessory : safe.bottom

  return {
    top: offsetTop + safe.top,
    bottom: offsetTop + height - bottomInset,
    left: offsetLeft + safe.left,
    right: offsetLeft + width - safe.right,
  }
}

const SETTLE_DELAYS_MS = [50, 150, 300, 500, 800]

export function watchVisibleArea(onChange: () => void): () => void {
  const viewport = window.visualViewport
  let timers: Array<ReturnType<typeof setTimeout>> = []
  let frame = 0

  const update = () => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(onChange)
  }

  const settle = () => {
    update()
    timers.forEach(clearTimeout)
    timers = SETTLE_DELAYS_MS.map((ms) => setTimeout(update, ms))
  }

  viewport?.addEventListener('resize', update)
  viewport?.addEventListener('scroll', update)
  window.addEventListener('resize', settle)

  window.addEventListener('scroll', update, true)
  document.addEventListener('focusin', settle)

  return () => {
    cancelAnimationFrame(frame)
    timers.forEach(clearTimeout)
    viewport?.removeEventListener('resize', update)
    viewport?.removeEventListener('scroll', update)
    window.removeEventListener('resize', settle)
    window.removeEventListener('scroll', update, true)
    document.removeEventListener('focusin', settle)
  }
}

function sameArea(a: VisibleArea | null, b: VisibleArea) {
  return (
    a !== null &&
    Math.abs(a.top - b.top) < 0.5 &&
    Math.abs(a.bottom - b.bottom) < 0.5 &&
    Math.abs(a.left - b.left) < 0.5 &&
    Math.abs(a.right - b.right) < 0.5
  )
}

export function useVisibleArea(active: boolean): VisibleArea | null {
  const [area, setArea] = useState<VisibleArea | null>(null)
  useEffect(() => {
    if (!active) {
      // react-doctor-disable-next-line react-doctor/no-adjust-state-on-prop-change -- The measurement belongs to the active subscription: deactivating clears it so a later activation never reports an area measured for an earlier keyboard and screen.
      setArea(null)

      return
    }

    const update = () => {
      const next = readVisibleArea()
      setArea((prev) => (sameArea(prev, next) ? prev : next))
    }

    update()

    return watchVisibleArea(update)
  }, [active])

  return area
}

export const EDGE_GAP_PX = 8

export interface FloatingPlacement {
  top: number
  left: number
  maxHeight: number

  side: 'top' | 'bottom'
}

export function placeBeside(options: {
  anchor: { top: number; bottom: number; left: number }
  size: { width: number; height: number }
  area: VisibleArea
  gap?: number
  prefer?: 'top' | 'bottom'
}): FloatingPlacement {
  const { size, area, gap = 6, prefer = 'bottom' } = options

  const clamp = (y: number) => Math.min(Math.max(y, area.top), area.bottom)

  const anchor = {
    top: clamp(options.anchor.top),
    bottom: clamp(options.anchor.bottom),
    left: options.anchor.left,
  }

  const below = area.bottom - EDGE_GAP_PX - (anchor.bottom + gap)
  const above = anchor.top - gap - (area.top + EDGE_GAP_PX)
  const fitsBelow = size.height <= below
  const fitsAbove = size.height <= above
  const roomier = below >= above ? 'bottom' : 'top'

  const side: 'top' | 'bottom' =
    prefer === 'bottom'
      ? fitsBelow
        ? 'bottom'
        : fitsAbove
          ? 'top'
          : roomier
      : fitsAbove
        ? 'top'
        : fitsBelow
          ? 'bottom'
          : roomier

  const room = Math.max(0, side === 'bottom' ? below : above)
  const height = Math.min(size.height, room)

  const top =
    side === 'bottom' ? anchor.bottom + gap : anchor.top - gap - height

  const maxLeft = area.right - EDGE_GAP_PX - size.width
  const left = Math.max(area.left + EDGE_GAP_PX, Math.min(anchor.left, maxLeft))

  return { top, left, maxHeight: room, side }
}

export interface CollisionBoundary {
  x: number
  y: number
  width: number
  height: number
}

export interface FloatingBoundary {
  collisionBoundary?: CollisionBoundary
  collisionPadding: number
}

export function useFloatingBoundary(): FloatingBoundary {
  const area = useVisibleArea(true)

  if (!area) return { collisionPadding: EDGE_GAP_PX }

  return {
    collisionBoundary: {
      x: area.left,
      y: area.top,
      width: Math.max(0, area.right - area.left),
      height: Math.max(0, area.bottom - area.top),
    },
    collisionPadding: EDGE_GAP_PX,
  }
}
