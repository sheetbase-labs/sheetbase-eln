import { useCallback, useEffect, useRef, useState } from 'react'

import { paneKind, workspaceHref } from '#/lib/workspace-state'
import type { PeekTarget } from './peek-card'

const HINT_DELAY = 700

/** Room for the longest wording, so it never runs off the right edge. */
const HINT_WIDTH = 430

export function recordAnchor(
  target: EventTarget | null,
): HTMLAnchorElement | null {
  if (!(target instanceof Element)) return null
  const anchor = target.closest('a[href]')

  if (!(anchor instanceof HTMLAnchorElement)) return null
  const href = workspaceHref(anchor.href, location.origin)

  if (!href || !paneKind(href).record) return null

  return anchor
}

export function focusedRecordAnchor(): HTMLAnchorElement | null {
  const active = document.activeElement

  if (active instanceof HTMLTableRowElement) {
    for (const anchor of active.querySelectorAll('a[href]')) {
      const found = recordAnchor(anchor)

      if (found) return found
    }

    return null
  }

  return active instanceof HTMLAnchorElement ? recordAnchor(active) : null
}

const ID_PATTERN = /^[A-Z]{2,5}-[A-Z0-9-]{2,}$/

const canHover = () =>
  'matchMedia' in window &&
  window.matchMedia('(hover: hover) and (pointer: fine)').matches

export const LONG_PRESS_MS = 450

export const LINK_MIME = 'application/x-sheetbase-link'

export const PAGE_MIME = 'application/x-sheetbase-page'

export const PANE_LINK_ATTRIBUTE = 'data-pane-link'

function scheduleHold(callback: () => void): () => void {
  const id = window.setTimeout(callback, LONG_PRESS_MS)

  return () => window.clearTimeout(id)
}

export function useRecordLinks(
  root: React.RefObject<HTMLElement | null>,
  onLongPress?: (anchor: HTMLAnchorElement) => void,
) {
  const longPress = useRef(onLongPress)

  useEffect(() => {
    longPress.current = onLongPress
  }, [onLongPress])

  const hovered = useRef<HTMLAnchorElement | null>(null)
  const hintSequence = useRef(0)

  const [hintAnchor, setHintAnchor] = useState<{
    anchor: HTMLAnchorElement
    id: number
  } | null>(null)

  const [hint, setHint] = useState<{ left: number; top: number } | null>(null)
  const [peek, setPeek] = useState<PeekTarget | null>(null)
  const [dragging, setDragging] = useState(false)

  const clearHint = useCallback(() => {
    setHintAnchor(null)
    setHint(null)
  }, [])

  useEffect(() => {
    const inside = (node: Element | null) =>
      !!node &&
      ((!!root.current && root.current.contains(node)) ||
        !!node.closest('[data-slot="dialog-content"]'))

    const onOver = (event: MouseEvent) => {
      if (!canHover()) return
      const anchor = recordAnchor(event.target)

      if (anchor === hovered.current) return
      clearHint()
      hovered.current = anchor && inside(anchor) ? anchor : null
      const current = hovered.current

      if (!current) return
      hintSequence.current += 1
      setHintAnchor({ anchor: current, id: hintSequence.current })
    }

    const onFocus = (event: FocusEvent) => {
      const anchor = recordAnchor(event.target)

      if (anchor && inside(anchor)) hovered.current = anchor
    }

    const onBlur = (event: FocusEvent) => {
      if (event.target === hovered.current) hovered.current = null
    }

    const dismiss = () => clearHint()

    const onDragStart = (event: DragEvent) => {
      const anchor =
        event.target instanceof Element ? event.target.closest('a[href]') : null

      if (!(anchor instanceof HTMLAnchorElement)) return
      const fromShell = anchor.hasAttribute(PANE_LINK_ATTRIBUTE)

      if (!fromShell && !inside(anchor)) return
      const href = workspaceHref(anchor.href, location.origin)

      if (!href || !event.dataTransfer) return
      event.dataTransfer.setData(LINK_MIME, href)

      if (!paneKind(href).record) event.dataTransfer.setData(PAGE_MIME, '1')
      event.dataTransfer.setData(
        'text/x-sheetbase-title',
        anchor.textContent.trim(),
      )
      event.dataTransfer.effectAllowed = 'copyLink'
      clearHint()
      setDragging(true)
    }

    const onDragEnd = () => setDragging(false)

    let cancelHold: (() => void) | null = null
    let origin = { x: 0, y: 0 }
    let fired = false

    const clearHold = () => {
      cancelHold?.()
      cancelHold = null
    }

    const onTouchDown = (event: PointerEvent) => {
      clearHold()
      fired = false

      if (event.pointerType !== 'touch') return
      const anchor = recordAnchor(event.target)

      if (!anchor || !inside(anchor)) return
      origin = { x: event.clientX, y: event.clientY }
      cancelHold = scheduleHold(() => {
        cancelHold = null
        fired = true
        longPress.current?.(anchor)
      })
    }

    const onTouchMove = (event: PointerEvent) => {
      if (
        cancelHold !== null &&
        Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 8
      )
        clearHold()
    }

    const swallow = (event: Event) => {
      if (!fired) return
      event.preventDefault()
      event.stopPropagation()
    }

    const onClickAfterHold = (event: MouseEvent) => {
      swallow(event)
      fired = false
    }

    const onContextMenu = (event: Event) => {
      if (fired || (cancelHold !== null && recordAnchor(event.target)))
        swallow(event)

      if (!fired && recordAnchor(event.target) && !canHover())
        event.preventDefault()
    }

    window.addEventListener('mouseover', onOver, true)
    window.addEventListener('focusin', onFocus, true)
    window.addEventListener('focusout', onBlur, true)
    window.addEventListener('scroll', dismiss, true)
    window.addEventListener('pointerdown', dismiss, true)
    window.addEventListener('keydown', dismiss, true)
    window.addEventListener('dragstart', onDragStart, true)
    window.addEventListener('dragend', onDragEnd, true)
    window.addEventListener('drop', onDragEnd, true)
    window.addEventListener('pointerdown', onTouchDown, true)
    window.addEventListener('pointermove', onTouchMove, true)
    window.addEventListener('pointerup', clearHold, true)
    window.addEventListener('pointercancel', clearHold, true)
    window.addEventListener('scroll', clearHold, true)
    window.addEventListener('click', onClickAfterHold, true)
    window.addEventListener('contextmenu', onContextMenu, true)

    return () => {
      window.removeEventListener('mouseover', onOver, true)
      window.removeEventListener('focusin', onFocus, true)
      window.removeEventListener('focusout', onBlur, true)
      window.removeEventListener('scroll', dismiss, true)
      window.removeEventListener('pointerdown', dismiss, true)
      window.removeEventListener('keydown', dismiss, true)
      window.removeEventListener('dragstart', onDragStart, true)
      window.removeEventListener('dragend', onDragEnd, true)
      window.removeEventListener('drop', onDragEnd, true)
      window.removeEventListener('pointerdown', onTouchDown, true)
      window.removeEventListener('pointermove', onTouchMove, true)
      window.removeEventListener('pointerup', clearHold, true)
      window.removeEventListener('pointercancel', clearHold, true)
      window.removeEventListener('scroll', clearHold, true)
      window.removeEventListener('click', onClickAfterHold, true)
      window.removeEventListener('contextmenu', onContextMenu, true)
      clearHold()
      clearHint()
    }
  }, [root, clearHint])

  useEffect(() => {
    if (!hintAnchor) return

    const timer = window.setTimeout(() => {
      const rect = hintAnchor.anchor.getBoundingClientRect()

      // In a list the row above can be the column headers, so the hint goes
      // below, and waits until the pointer has stopped moving down the rows.
      const inList = hintAnchor.anchor.closest('tr') !== null
      const above = inList ? -1 : rect.top - 30
      setHint({
        left: Math.max(4, Math.min(rect.left, window.innerWidth - HINT_WIDTH)),
        top: above >= 4 ? above : rect.bottom + 6,
      })
    }, HINT_DELAY)

    return () => window.clearTimeout(timer)
  }, [hintAnchor])

  const peekHovered = useCallback(
    (
      paneLabel: (el: Element) => string | undefined,
      held?: HTMLAnchorElement,
    ) => {
      const anchor = held ?? hovered.current ?? focusedRecordAnchor()

      if (!anchor) return false
      const href = workspaceHref(anchor.href, location.origin)

      if (!href) return false
      const text = anchor.textContent.trim()
      const identifier = ID_PATTERN.test(text) ? text : undefined
      const rect = anchor.getBoundingClientRect()
      clearHint()
      setPeek({
        href,
        title: identifier ? paneKind(href).label : text || paneKind(href).label,
        identifier,
        from: paneLabel(anchor),
        rect: { left: rect.left, top: rect.top, bottom: rect.bottom },
      })

      return true
    },
    [clearHint],
  )

  const hoveredAnchor = useCallback(() => hovered.current, [])

  return { hint, peek, setPeek, peekHovered, dragging, hoveredAnchor }
}
