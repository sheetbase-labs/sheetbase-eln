import type { ReactNode } from 'react'

import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from '#/components/ui/collapsible'

/**
 * One folded group in the chart builder's left panel. The trigger names the
 * group and shows what it is set to now, so a closed group still says what it
 * does to the chart.
 */
export function ChartConfigGroup({
  title,
  summary,
  defaultOpen = false,
  children,
}: {
  title: string

  summary?: ReactNode
  defaultOpen?: boolean
  children: ReactNode
}) {
  return (
    <Collapsible
      defaultOpen={defaultOpen}
      className="border-t border-border-subtle pt-1"
    >
      <CollapsibleTrigger className="flex h-9 w-full justify-start gap-2 font-medium max-md:h-11">
        <span>{title}</span>
        {summary ? (
          <span className="ml-auto min-w-0 truncate font-normal text-fg-muted">
            {summary}
          </span>
        ) : null}
      </CollapsibleTrigger>
      <CollapsiblePanel className="flex flex-col gap-3 pb-3 pt-1">
        {children}
      </CollapsiblePanel>
    </Collapsible>
  )
}
