import { Link } from '@tanstack/react-router'
import { z } from 'zod'
import type { ReactNode } from 'react'

import { cn } from '#/lib/utils'
import { objectPath } from '#/lib/navigation'
import {
  openBesideOnAlt,
  useWorkspaceNavigation,
} from '#/components/workspace/workspace-navigation'

export function ObjectLink({
  kind,
  id,
  identifier,
  children,
  mono = true,
  className,
}: {
  kind: string

  id?: string | null

  identifier?: string | null
  children?: ReactNode

  mono?: boolean
  className?: string
}) {
  const ref = id || identifier || ''
  const workspace = useWorkspaceNavigation()
  const to = ref ? objectPath(kind, ref) : null
  const label = children ?? identifier ?? id ?? ''

  if (!to) {
    return <span className={cn(mono && 'mono', className)}>{label}</span>
  }

  return (
    <Link
      to={to}

      data-record-link=""
      className={cn('text-link', mono && 'mono', className)}

      onClick={(event) => {
        event.stopPropagation()
        openBesideOnAlt(
          workspace,
          to,
          event,

          z.string().safeParse(label).data,
        )
      }}
    >
      {label}
    </Link>
  )
}
