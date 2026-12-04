import { Tabs } from '#/components/ui/tabs'
import type { LinkProps } from '@tanstack/react-router'

export function SectionTabs({
  label,
  items,
}: {
  label: string
  items: readonly { label: string; link: LinkProps }[]
}) {
  return (
    <div className="px-4 pt-3 md:px-8">
      <Tabs
        mode="url"
        variant="segment"
        label={label}
        phoneKeep={4}
        items={[...items]}
      />
    </div>
  )
}
