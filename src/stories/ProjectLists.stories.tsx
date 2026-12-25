import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { ListLoadError } from '#/components/ui/list-load-error'
import { Button } from '#/components/ui/button'
import { MobileList } from '#/components/projects/mobile-list'
import type { MobileRow } from '#/components/projects/mobile-list'
import {
  ProjectList,
  ProjectListOutOfRange,
} from '#/components/projects/project-list'
import { DataClientError } from '#/lib/data-client'
import { screenRoutes } from './screen-stories'

const meta = {
  title: 'Projects/Project lists',
  parameters: {
    layout: 'fullscreen',
    tanstack: {
      router: {
        route: screenRoutes('/projects/$projectId', ['/records/$recordId']),
        path: '/projects/$projectId',
        params: { projectId: 'prj-1' },
      },
    },
  },
  decorators: [
    (Story) => (
      <div className="w-[900px] max-w-full">
        <Story />
      </div>
    ),
  ],
} satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

type ExperimentRow = {
  key: string
  id: string
  title: string
  status: string
  owner: string
}

const rows: ExperimentRow[] = [
  {
    key: 'e1',
    id: 'EXP-2026-0041',
    title: 'Week-12 readout',
    status: 'In progress',
    owner: 'Ada Scientist',
  },
  {
    key: 'e2',
    id: 'EXP-2026-0038',
    title: 'Freeze–thaw stability',
    status: 'In review',
    owner: 'Marco Silva',
  },
]

const cols = [
  { key: 'id', label: 'ID', cell: (row: ExperimentRow) => row.id },
  { key: 'title', label: 'Title', cell: (row: ExperimentRow) => row.title },
  { key: 'status', label: 'Status', cell: (row: ExperimentRow) => row.status },
  { key: 'owner', label: 'Owner', cell: (row: ExperimentRow) => row.owner },
]

const mobile: MobileRow[] = [
  {
    key: 'e1',
    title: 'Week-12 readout',
    meta: 'EXP-2026-0041 · Ada Scientist',
    status: { tone: 'progress', label: 'In progress' },
  },
  {
    key: 'e2',
    title: 'Freeze–thaw stability',
    meta: 'EXP-2026-0038 · Marco Silva',
    status: { tone: 'review', label: 'In review' },
  },
]

export const WithRows: Story = {
  render: () => (
    <ProjectList
      title="Experiments"
      count={rows.length}
      cols={cols}
      rows={rows}
      mobile={mobile}
      empty={{ title: 'No experiments yet', body: 'Create one to begin.' }}
    />
  ),
}

export const Empty: Story = {
  render: () => (
    <ProjectList
      title="Experiments"
      count={0}
      cols={cols}
      rows={[]}
      mobile={[]}
      empty={{
        icon: 'flask',
        title: 'No experiments yet',
        body: 'An experiment records the work; its results and samples hang off it.',
        action: <Button variant="primary">New experiment</Button>,
      }}
    />
  ),
}

export const PageOutOfRange: Story = {
  render: () => (
    <ProjectListOutOfRange
      total={41}
      label="experiments"
      link={{ to: '/projects/$projectId', params: { projectId: 'prj-1' } }}
    />
  ),
}

export const Denied: Story = {
  render: () => (
    <ListLoadError
      error={new DataClientError('permission_denied', 'Permission denied', 403)}
      onRetry={() => {}}
      list="this project's experiments"
    />
  ),
}

export const Failed: Story = {
  render: () => (
    <ListLoadError
      error={new Error('The workspace connection failed.')}
      onRetry={() => {}}
      list="this project's experiments"
    />
  ),
}

export const MobileRows: Story = {
  render: () => (
    <div className="w-[390px] border-y border-border">
      <MobileList
        label="Experiments"
        rows={[
          mobile[0],
          mobile[1],
          {
            key: 'e3',
            title: 'Buffer screening',
            meta: 'EXP-2026-0030',
            status: { tone: 'stored', label: 'Archived' },
          },
          { key: 'e4', title: 'No status recorded yet' },
        ]}
      />
    </div>
  ),
}

export const MobileRowsSelected: Story = {
  render: () => (
    <div className="w-[390px] border-y border-border">
      <MobileList
        label="Experiments"
        rows={[
          { ...mobile[0], selected: true },
          { ...mobile[1], selected: true, status: undefined },
        ]}
      />
    </div>
  ),
}
