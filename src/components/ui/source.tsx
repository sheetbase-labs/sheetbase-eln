import { Icon } from '#/components/icons'
import { cn } from '#/lib/utils'

const kinds = {
  dataset: 'database',
  record: 'link',
  calc: 'code',
  local: 'edit',
} as const

export type SourceKind = keyof typeof kinds

export function Source({
  kind,
  children,
  className,
}: {
  kind: SourceKind
  children: React.ReactNode
  className?: string
}) {
  return (
    <span
      data-slot="source"
      className={cn(
        'inline-flex items-center gap-[3px] whitespace-nowrap text-[10px] font-normal leading-[14px]',
        kind === 'local' ? 'text-link' : 'text-fg-muted',
        className,
      )}
    >
      <Icon name={kinds[kind]} size={10} />
      {children}
    </span>
  )
}

export function Diff({
  before,
  after,
  className,
}: {
  before?: React.ReactNode
  after?: React.ReactNode
  className?: string
}) {
  return (
    <span data-slot="diff" className={cn('whitespace-nowrap', className)}>
      {before != null && before !== '' ? <del>{before}</del> : null}
      {before != null && before !== '' && after != null ? ' ' : null}
      {after != null ? <ins>{after}</ins> : null}
    </span>
  )
}
