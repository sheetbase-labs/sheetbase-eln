import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { Tabs } from '#/components/ui/tabs'

const meta = {
  title: 'UI/Tab family',
  component: Tabs,
  args: {
    label: 'Views',
    mode: 'state' as const,
    value: 'all',
    onValueChange: () => {},
    items: [
      { key: 'all', label: 'All', count: 24 },
      { key: 'mine', label: 'Mine', count: 3 },
      { key: 'issues', label: 'Issues', count: 0 },
    ],
  },
} satisfies Meta<typeof Tabs>

export default meta

type Story = StoryObj<typeof meta>

export const StateStrip: Story = {
  render: () => (
    <Strip>
      <Tabs
        mode="state"
        label="Dataset lists"
        value="all"
        onValueChange={() => {}}
        items={[
          { key: 'all', label: 'All', count: 24 },
          { key: 'mine', label: 'Mine', count: 3 },
          { key: 'issues', label: 'Issues' },
        ]}
      />
    </Strip>
  ),
}

export const StateSegment: Story = {
  render: () => <SegmentDemo />,
}

export const StateChips: Story = {
  render: () => <ChipDemo />,
}

export const OverflowAt390: Story = {
  render: () => (
    <div className="w-[390px] border border-border p-2">
      <Tabs
        mode="state"
        label="Views at 390 pixels"
        value="longest"
        onValueChange={() => {}}
        items={[
          { key: 'latest', label: 'Latest revisions', count: 118 },
          { key: 'awaiting', label: 'Awaiting my review', count: 4 },
          { key: 'longest', label: 'Changed by anyone else', count: 96 },
        ]}
      />
    </div>
  ),
}

export const UrlSearchParamTabs: Story = {
  render: () => (
    <Strip>
      <Tabs
        mode="url"
        label="Dataset lists"
        value="mine"
        items={[
          {
            key: 'all',
            label: 'All',
            count: 24,
            link: { to: '/datasets', search: { tab: undefined } },
          },
          {
            key: 'mine',
            label: 'Mine',
            count: 3,
            link: { to: '/datasets', search: { tab: 'mine' } },
          },
          {
            key: 'issues',
            label: 'Issues',
            count: 0,
            link: { to: '/datasets', search: { tab: 'issues' } },
          },
        ]}
      />
      <p className="py-3 text-body text-fg-muted">
        Mine is current: a nav of links, the current one carrying{' '}
        <span className="mono">aria-current=&quot;page&quot;</span> and no{' '}
        <span className="mono">aria-selected</span>.
      </p>
    </Strip>
  ),
}

function Strip({ children }: { children: React.ReactNode }) {
  return (
    <div className="border-b border-border bg-surface px-4 pt-3">
      <h1 className="text-title">Datasets</h1>
      <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none]">
        {children}
      </div>
    </div>
  )
}

function SegmentDemo() {
  const [view, setView] = useState('week')

  return (
    <div className="flex items-center gap-2">
      <span className="text-label text-fg-muted">View</span>
      <Tabs
        mode="state"
        variant="segment"
        label="Schedule view"
        value={view}
        onValueChange={setView}
        items={[
          { key: 'day', label: 'Day' },
          { key: 'week', label: 'Week' },
        ]}
      />
    </div>
  )
}

function ChipDemo() {
  const [section, setSection] = useState('projects')

  return (
    <div className="w-[390px]">
      <Tabs
        mode="state"
        variant="chip"
        label="Portal sections"
        value={section}
        onValueChange={setSection}
        items={[
          { key: 'projects', label: 'Projects' },
          { key: 'reports', label: 'Reports' },
          { key: 'messages', label: 'Messages' },
        ]}
      />
    </div>
  )
}
