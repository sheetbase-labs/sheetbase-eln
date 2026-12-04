'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export function PaneHeaderSlot({
  children,
  fallback = null,
}: {
  children: React.ReactNode
  fallback?: React.ReactNode
}) {
  const anchor = useRef<HTMLSpanElement>(null)
  const [target, setTarget] = useState<HTMLElement | null>(null)

  useEffect(() => {
    const pane = anchor.current?.closest<HTMLElement>('[data-workspace-pane]')

    setTarget(
      pane?.querySelector<HTMLElement>('[data-pane-page-actions]') ?? null,
    )
  }, [])

  return (
    <>
      <span ref={anchor} hidden data-pane-header-slot />
      {target ? createPortal(children, target) : fallback}
    </>
  )
}
