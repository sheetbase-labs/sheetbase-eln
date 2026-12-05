import type * as React from 'react'

import type { InspectorTab } from '#/components/record'
import type { ResolvedExtensionContribution } from '#/lib/extensions/registry'

export function toExtensionPanelTabs(
  panels: readonly ResolvedExtensionContribution[],
  renderContent: (panel: ResolvedExtensionContribution) => React.ReactNode,
): InspectorTab[] {
  const tabs: InspectorTab[] = []

  for (const panel of panels) {
    const content = renderContent(panel)

    if (!content) continue

    tabs.push({
      id: `extension-${panel.extensionKey}-${panel.id}`,
      label: panel.title,
      content,
    })
  }

  return tabs
}
