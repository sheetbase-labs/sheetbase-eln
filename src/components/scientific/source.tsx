import { Icon } from '#/components/icons'
import type { IconName } from '#/components/icons'
import { cn } from '#/lib/utils'

export type SourceKind = 'dataset' | 'record' | 'calc' | 'local'

const SOURCE_ICON: Record<SourceKind, IconName> = {
  dataset: 'database',
  record: 'link',
  calc: 'code',
  local: 'edit',
}

const SOURCE_LABEL: Record<SourceKind, string> = {
  dataset: 'Dataset',
  record: 'Record',
  calc: 'Calculated',
  local: 'Local',
}

export interface SourceProps {
  kind: SourceKind
  title?: string
  className?: string
}

export function Source({ kind, title, className }: SourceProps) {
  return (
    <span
      data-slot="source"
      title={title ?? SOURCE_LABEL[kind]}
      className={cn(
        'inline-flex items-center gap-1 leading-[14px] whitespace-nowrap text-fg-muted',
        kind === 'local' && 'text-link',
        className,
      )}
    >
      <Icon name={SOURCE_ICON[kind]} size={10} />
      <span className="text-micro">{SOURCE_LABEL[kind]}</span>
    </span>
  )
}
