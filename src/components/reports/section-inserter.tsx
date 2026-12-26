import { Icon } from '#/components/icons'
import type { IconName } from '#/components/icons'
import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { EmptyState } from '#/components/ui/empty-state'
import { IconButton } from '#/components/ui/icon-button'
import type { ReportSection } from '#/lib/reports'
import { cn } from '#/lib/utils'
import { t } from '#/copy'

/** What a person can put into the report, each at a place in it. */
export interface SectionInserts {
  addText: (index: number) => void
  pickResult: (index: number) => void
  compare: (index: number, section: ReportSection | null) => void
  /** Null when no plugin writes report sections. */
  addPlugin: ((index: number) => void) | null
}

interface Choice {
  icon: IconName
  label: string
  onChoose: (index: number) => void
}

function choices(inserts: SectionInserts): Choice[] {
  return [
    {
      icon: 'pilcrow',
      label: t('projects.reports.insert.text'),
      onChoose: inserts.addText,
    },
    {
      icon: 'flask',
      label: t('projects.reports.insert.result'),
      onChoose: inserts.pickResult,
    },
    {
      icon: 'table',
      label: t('projects.reports.insert.comparison'),
      onChoose: (index) => inserts.compare(index, null),
    },
    ...(inserts.addPlugin
      ? [
          {
            icon: 'puzzle' as const,
            label: t('projects.reports.insert.plugin'),
            onChoose: inserts.addPlugin,
          },
        ]
      : []),
  ]
}

/** The line between two sections, with a button that adds one there. */
export function SectionInserter({
  index,
  inserts,
  shown = false,
}: {
  index: number
  inserts: SectionInserts
  /** Always drawn, not only under the pointer. */
  shown?: boolean
}) {
  return (
    <div
      className={cn(
        'relative flex h-7 items-center justify-center max-md:h-10',
        !shown &&
          'opacity-0 transition-opacity duration-150 focus-within:opacity-100 hover:opacity-100 has-data-popup-open:opacity-100 max-md:hidden',
      )}
    >
      <span
        aria-hidden="true"
        className="absolute inset-x-0 top-1/2 h-px bg-border"
      />
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <IconButton
              icon="plus"
              label={t('projects.reports.insert.here')}
              className="relative bg-surface"
            />
          }
        />
        <DropdownMenuContent align="center">
          {choices(inserts).map((choice) => (
            <DropdownMenuItem
              key={choice.label}
              icon={choice.icon}
              onClick={() => choice.onChoose(index)}
            >
              {choice.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

/** An empty report: the ways to start it, in the open. */
export function EmptyReport({ inserts }: { inserts: SectionInserts }) {
  return (
    <EmptyState
      title={t('projects.reports.builder.emptyTitle')}
      description={t('projects.reports.builder.emptyBody')}
      action={choices(inserts).map((choice) => (
        <Button key={choice.label} onClick={() => choice.onChoose(0)}>
          <Icon name={choice.icon} size={14} />
          {choice.label}
        </Button>
      ))}
    />
  )
}
