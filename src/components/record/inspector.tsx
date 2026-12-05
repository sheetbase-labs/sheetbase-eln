import { t } from '#/copy'
import * as React from 'react'

import { cn } from '#/lib/utils'

import { InspectorContent } from './inspector-content'
import type { InspectorState } from './inspector-content'
import { InspectorHeader } from './inspector-header'
import type { InspectorTab } from './inspector-tabs'

export type { InspectorState } from './inspector-content'

export type { InspectorTab } from './inspector-tabs'

export interface InspectorProps {
  recordType?: string
  title: string

  status?: React.ReactNode
  tabs: InspectorTab[]
  defaultTab?: string
  state?: InspectorState
  onClose?: () => void
  className?: string

  hideHeader?: boolean
}

export function Inspector({
  recordType,
  title,
  status,
  tabs,
  defaultTab,
  state = 'loaded',
  onClose,
  className,
  hideHeader = false,
}: InspectorProps) {
  const initial = defaultTab ?? tabs[0]?.id
  const [chosenTab, setActiveTab] = React.useState(initial)

  const activeTab =
    tabs.length === 0
      ? ''
      : (tabs.find((tab) => tab.id === chosenTab) ?? tabs[0]).id

  const showTabs = state === 'loaded' && tabs.length > 0

  return (
    <div
      className={cn('flex h-full min-w-0 flex-col bg-surface', className)}
      aria-label={t('notebook.inspector.ariaLabel')}
    >
      {/* Identity header — omitted when hideHeader is set (e.g. notebook
          inspector where the title is already in the sticky record header) */}
      {!hideHeader ? (
        <InspectorHeader
          recordType={recordType}
          title={title}
          status={status}
          onClose={onClose}
        />
      ) : null}

      {/* The inspector owns the only scroll region; identity and tabs remain pinned. */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <InspectorContent
          state={state}
          tabs={tabs}
          activeTab={activeTab}
          onTabChange={setActiveTab}
          showTabs={showTabs}
          onClose={onClose}
          hideHeader={hideHeader}
        />
      </div>
    </div>
  )
}
