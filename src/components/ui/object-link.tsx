import { Link } from '@tanstack/react-router'
import { z } from 'zod'
import type { ReactNode } from 'react'

import { cn } from '#/lib/utils'
import { objectPath } from '#/lib/navigation'
import {
  openBesideOnAlt,
  useWorkspaceNavigation,
} from '#/components/workspace/workspace-navigation'

/**
 * The one look of a link to a record: blue with a dotted underline that turns
 * solid on hover. IDs are set in mono, names in the body face.
 */
export const objectLinkClass =
  'text-link underline decoration-dotted decoration-from-font underline-offset-[3px] hover:decoration-solid'

const RECORD_ID = /^[A-Z]{1,6}-?\d[\w-]*$/

export function ObjectLink({
  kind,
  id,
  identifier,
  children,
  mono,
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

  const isMono =
    mono ??
    (children == null ||
      RECORD_ID.test(z.string().safeParse(label).data?.trim() ?? ''))

  if (!to) {
    return <span className={cn(isMono && 'mono', className)}>{label}</span>
  }

  return (
    <Link
      to={to}

      data-record-link=""
      className={cn(objectLinkClass, isMono && 'mono', className)}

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
