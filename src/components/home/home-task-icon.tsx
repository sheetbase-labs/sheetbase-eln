import { Icon } from '#/components/icons'
import type { IconName } from '#/components/icons'
import type { HomeTaskKind } from '#/lib/home-plan'

const ICON: Record<HomeTaskKind, { name: IconName; className: string }> = {
  review: { name: 'edit', className: 'text-review' },
  dataset: { name: 'warn', className: 'text-danger' },
  material: { name: 'warn', className: 'text-warning-text' },
  milestone: { name: 'clock', className: 'text-fg-muted' },
  experiment: { name: 'flask', className: 'text-fg-muted' },
}

export function HomeTaskIcon({ kind }: { kind: HomeTaskKind }) {
  return (
    <span className={ICON[kind].className}>
      <Icon name={ICON[kind].name} size={14} />
    </span>
  )
}
