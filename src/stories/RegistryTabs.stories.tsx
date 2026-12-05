import type { Meta, StoryObj } from '@storybook/tanstack-react'

import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '#/components/reui/tabs'

const meta = {
  title: 'UI/Registry tabs',
  component: Tabs,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
} satisfies Meta<typeof Tabs>

export default meta

type Story = StoryObj<typeof meta>

const PANELS = {
  summary: 'Twelve runs in this project; three are waiting for review.',
  runs: 'Run 148 finished in 38 s and proposed one figure.',
  evidence: 'Four files are attached, all pinned to a snapshot.',
}

export const Default: Story = {
  render: () => (
    <div className="w-[520px]">
      <Tabs defaultValue="summary">
        <TabsList>
          <TabsTrigger value="summary">Summary</TabsTrigger>
          <TabsTrigger value="runs">Runs</TabsTrigger>
          <TabsTrigger value="evidence">Evidence</TabsTrigger>
        </TabsList>
        <TabsContent value="summary">{PANELS.summary}</TabsContent>
        <TabsContent value="runs">{PANELS.runs}</TabsContent>
        <TabsContent value="evidence">{PANELS.evidence}</TabsContent>
      </Tabs>
    </div>
  ),
}

export const WithDisabledTab: Story = {
  render: () => (
    <div className="w-[520px]">
      <Tabs defaultValue="summary">
        <TabsList>
          <TabsTrigger value="summary">Summary</TabsTrigger>
          <TabsTrigger value="runs">Runs</TabsTrigger>
          <TabsTrigger value="signed" disabled>
            Signed
          </TabsTrigger>
        </TabsList>
        <TabsContent value="summary">{PANELS.summary}</TabsContent>
        <TabsContent value="runs">{PANELS.runs}</TabsContent>
      </Tabs>
    </div>
  ),
}

export const UrlStripForComparison: Story = {
  render: () => (
    <div className="flex w-[520px] items-center gap-1 rounded-lg bg-surface-muted p-1 text-label text-fg-muted">
      {['Summary', 'Runs', 'Evidence'].map((label, index) => (
        <a
          key={label}
          href="#"
          aria-current={index === 0 ? 'page' : undefined}
          className="rounded-md px-3 py-1 font-medium text-fg no-underline aria-[current=page]:bg-surface aria-[current=page]:shadow"
        >
          {label}
        </a>
      ))}
    </div>
  ),
}
