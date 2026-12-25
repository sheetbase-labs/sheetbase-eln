import { Children, createContext, useContext, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { z } from 'zod'

import { cn } from '#/lib/utils'
import {
  followInPane,
  openBesideOnAlt,
  useWorkspaceNavigation,
} from '#/components/workspace/workspace-navigation'
import { t } from '#/copy'

const densities = {
  card: {
    row: 'gap-3 rounded-md border border-border bg-surface p-3',

    titleClass: 'text-prose font-medium',
    metaClass: 'text-caption text-fg-muted',
  },

  list: {
    row: 'gap-2 rounded-md px-2 py-1.5',

    titleClass: 'text-caption font-medium',
    metaClass: 'text-micro text-fg-muted',
  },
} as const

export type RowDensity = keyof typeof densities

const RowListContext = createContext<RowDensity | null>(null)

export type RowProps = Omit<
  React.HTMLAttributes<HTMLElement>,
  'title' | 'children' | 'className' | 'onClick'
> & {
  [dataAttribute: `data-${string}`]: string | number | boolean | undefined

  leading?: React.ReactNode

  kind?: React.ReactNode

  title: React.ReactNode

  meta?: React.ReactNode

  trailing?: React.ReactNode

  density?: RowDensity

  to?: string

  href?: string

  /** With `to`, a plain click runs this instead of leaving the page; the link
      still opens in a new tab or beside. */
  onClick?: () => void

  detail?: string
  className?: string
}

function RowBody({
  leading,
  kind,
  title,
  meta,
  trailing,
  scale,
}: {
  leading: React.ReactNode
  kind: React.ReactNode
  title: React.ReactNode
  meta: React.ReactNode
  trailing: React.ReactNode
  scale: (typeof densities)[RowDensity]
}) {
  return (
    <>
      {leading ? (
        <span className="flex shrink-0 items-center">{leading}</span>
      ) : null}
      <span className="min-w-0 flex-1">
        <span className={cn('block truncate', scale.titleClass)}>{title}</span>
        {kind || (meta !== undefined && meta !== null) ? (
          <span className={cn('block truncate', scale.metaClass)}>
            {kind ? <span>{kind}</span> : null}
            {kind && meta !== undefined && meta !== null ? ' · ' : null}
            {meta !== undefined && meta !== null ? <span>{meta}</span> : null}
          </span>
        ) : null}
      </span>
      {trailing ? (
        <span className="flex shrink-0 items-center gap-1">{trailing}</span>
      ) : null}
    </>
  )
}

export function Row({
  leading,
  kind,
  title,
  meta,
  trailing,
  density: densityProp,
  to,
  href,
  onClick,
  detail,
  className,
  ...props
}: RowProps) {
  const workspace = useWorkspaceNavigation()
  const inList = useContext(RowListContext)
  const density = densityProp ?? inList ?? 'list'
  const scale = densities[density]

  const interactive =
    to !== undefined || href !== undefined || onClick !== undefined

  const frame = cn(
    'flex w-full items-center text-left',
    scale.row,
    interactive &&
      'cursor-pointer no-underline transition-colors hover:bg-surface-hover active:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus',
    className,
  )

  const body = (
    <RowBody
      leading={leading}
      kind={kind}
      title={title}
      meta={meta}
      trailing={trailing}
      scale={scale}
    />
  )

  const tooltip = inList === null ? detail : undefined

  const titleAsText = z.string().safeParse(title)

  // SAFETY: Row accepts any in-app path as a plain string and the router

  const destination = to as never

  const element = to ? (
    <Link
      to={destination}
      className={frame}
      title={tooltip}
      {...props}
      onClick={(event) => {
        const beside = openBesideOnAlt(
          workspace,
          to,
          event,
          titleAsText.success ? titleAsText.data : undefined,
        )

        if (!beside && onClick) followInPane(event, onClick)
      }}
    >
      {body}
    </Link>
  ) : href ? (
    <a href={href} className={frame} title={tooltip} {...props}>
      {body}
    </a>
  ) : onClick ? (
    <button
      type="button"
      onClick={onClick}
      className={frame}
      title={tooltip}
      {...props}
    >
      {body}
    </button>
  ) : (
    <div className={frame} title={tooltip} {...props}>
      {body}
    </div>
  )

  return inList === null ? element : <li title={detail}>{element}</li>
}

export type RowListProps = Omit<React.ComponentProps<'ul'>, 'children'> & {
  density?: RowDensity

  divided?: boolean

  empty?: React.ReactNode

  limit?: number
  children?: React.ReactNode
}

export function RowList({
  density = 'list',
  divided = false,
  empty,
  limit,
  className,
  children,
  ...props
}: RowListProps) {
  const [expanded, setExpanded] = useState(false)
  const items = Children.toArray(children)

  if (items.length === 0) return empty === undefined ? null : <>{empty}</>

  const windowed = limit !== undefined && !expanded && items.length > limit
  const shown = windowed ? items.slice(0, limit) : items

  return (
    <>
      <RowListContext.Provider value={density}>
        <ul
          className={cn(
            'm-0 flex list-none flex-col p-0',
            divided ? 'divide-y divide-border-subtle' : 'gap-1',
            className,
          )}
          {...props}
        >
          {shown}
        </ul>
      </RowListContext.Provider>
      {windowed ? (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="mt-0.5 px-1 text-caption text-fg-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
        >
          {t('settings.uiKit.row.show', { length: items.length })}
        </button>
      ) : null}
    </>
  )
}
