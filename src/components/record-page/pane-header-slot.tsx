'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { usePaneContext } from '#/components/workspace/workspace-navigation'

export function PaneHeaderSlot({
  children,
  fallback = null,
}: {
  children: React.ReactNode
  fallback?: React.ReactNode
}) {
  const { embedded } = usePaneContext()
  const anchor = useRef<HTMLSpanElement>(null)
  const [target, setTarget] = useState<HTMLElement | null>(null)

  useEffect(() => {
    if (embedded) return

    const pane = anchor.current?.closest<HTMLElement>('[data-workspace-pane]')

    setTarget(
      pane?.querySelector<HTMLElement>('[data-pane-page-actions]') ?? null,
    )
  }, [embedded])

  return (
    <>
      <span ref={anchor} hidden data-pane-header-slot />
      {target ? createPortal(children, target) : fallback}
    </>
  )
}
