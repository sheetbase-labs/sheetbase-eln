import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'
import { expect, screen, userEvent } from 'storybook/test'

import { AppShell } from '#/components/shell/app-shell'
import { Button } from '#/components/ui/button'
import { Muted, PageHeader } from '#/components/ui/layout'
import type { Notification } from '#/components/types'
import type { ShellCounts } from '#/lib/shell-counts.server'
import { screenQueryClient, screenRoutes, withApiReads } from './screen-stories'

const WORKSPACE_ID = '0198d970-e266-4000-8000-0000000000w1'

const SHELL_ROUTES = screenRoutes('/', [
  '/projects/$projectId',
  '/datasets/$datasetId',
  '/samples/$sampleId',
  '/sheets/new/$sheetId',
  '/records/$recordId',
  '/pipelines/runs/$runId',
  '/experiments/new',
  '/inbox',
  '/schedule',
  '/protocols',
  '/templates',
  '/materials',
  '/instruments',
  '/analysis',
  '/models',
  '/settings',
  '/help',
  '/search',
  '/import',
])

const notifications: Notification[] = [
  {
    id: 'note-1',
    to: { kind: 'review', id: '0198d970-e266-4000-8000-0000000000r1' },
    unread: true,
    html: '<b>Ava Chen</b> asked you to review <b>Ambr run 12</b>',
    when: '20 min ago',
  },
  {
    id: 'note-2',
    to: { kind: 'dataset', id: '0198d970-e266-4000-8000-000000000d01' },
    unread: true,
    html: 'Plate reader import committed <b>96 rows</b> to TB-02 plate readings',
    when: '2 h ago',
  },
  {
    id: 'note-3',
    to: { kind: 'pipeline-run', id: 'run-7' },
    unread: true,
    html: 'Pipeline <b>Stability QC</b> finished with 2 flagged rows',
    when: 'yesterday',
  },
  {
    id: 'note-4',
    to: { kind: 'sheet', id: 'sheet-3' },
    unread: false,
    html: 'Your working sheet <b>Dilution maths</b> was updated by Mo Analyst',
    when: '2 days ago',
  },
]

const counts: ShellCounts = {
  inbox: '4',
  datasets: '12',
  pipelines: '3',
}

const pinned = [
  {
    kind: 'project',
    id: '0198d970-e266-4000-8000-0000000000p1',
    name: 'TB-02 stability',
    page: 'projects',
    to: '/projects/0198d970-e266-4000-8000-0000000000p1',
  },
  {
    kind: 'record',
    id: '0198d970-e266-4000-8000-0000000000e1',
    name: 'Ambr screening, run 4',
    page: 'experiments',
    to: '/experiments/0198d970-e266-4000-8000-0000000000e1',
  },
  {
    kind: 'instrument',
    id: '0198d970-e266-4000-8000-0000000000i1',
    name: 'Plate reader 2',
    page: 'instruments',
    to: '/instruments/0198d970-e266-4000-8000-0000000000i1',
  },
]

const shellData = {
  me: {
    id: 'user-1',
    name: 'Ada Scientist',
    initials: 'AS',
    role: 'owner',
  },
  notifications,
  pinned,
  counts,
  workspace: { id: WORKSPACE_ID, name: 'TB-02 programme' },
  workspaces: [
    { id: WORKSPACE_ID, name: 'TB-02 programme' },
    { id: '0198d970-e266-4000-8000-0000000000w2', name: 'Ambr screening' },
  ],
}

const client = screenQueryClient()

client.setQueryData(
  ['ui-port', 'experiments', 'projects'],
  new Map([
    ['0198d970-e266-4000-8000-0000000000p1', 'TB-02 stability'],
    ['0198d970-e266-4000-8000-0000000000p2', 'Ambr screening'],
  ]),
  { updatedAt: Date.now() + 60 * 60 * 1000 },
)

const meta = {
  title: 'Shell/App shell',
  parameters: {
    layout: 'fullscreen',
    tanstack: {
      router: { route: SHELL_ROUTES, path: '/' },
    },
  },
  decorators: [
    withApiReads('error'),
    (Story) => (
      <QueryClientProvider client={client}>
        <Story />
      </QueryClientProvider>
    ),
  ],
} satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

function RoutedPage() {
  return (
    <>
      <PageHeader
        trail={[{ label: 'Projects', link: { to: '/projects' } }]}
        title="TB-02 stability"
        meta={<span>4 experiments · 2 datasets</span>}
        actions={
          <Button variant="primary" icon="plus">
            New experiment
          </Button>
        }
      />
      <div className="flex flex-col gap-2 p-4 md:p-6">
        <Muted>
          The routed page renders here. This story fills the shell&rsquo;s main
          area so the chrome around it is what is being shown.
        </Muted>
      </div>
    </>
  )
}

export const Shell: Story = {
  render: () => (
    <AppShell data={shellData}>
      <RoutedPage />
    </AppShell>
  ),
}

export const NotificationsOpen: Story = {
  render: () => (
    <AppShell data={shellData}>
      <RoutedPage />
    </AppShell>
  ),
  play: async () => {
    await userEvent.click(
      await screen.findByRole('button', { name: 'Notifications, 3 unread' }),
    )
    await expect(await screen.findByText('Mark all read')).toBeInTheDocument()
    await expect(screen.getAllByLabelText('Unread')).toHaveLength(3)
  },
}

export const NotificationsEmpty: Story = {
  render: () => (
    <AppShell data={{ ...shellData, notifications: [] }}>
      <RoutedPage />
    </AppShell>
  ),
  play: async () => {
    await userEvent.click(
      await screen.findByRole('button', { name: 'Notifications' }),
    )
    await expect(
      await screen.findByText('Nothing new right now'),
    ).toBeInTheDocument()
  },
}

export const UnknownInboxCount: Story = {
  render: () => (
    <AppShell data={{ ...shellData, counts: { ...counts, inbox: null } }}>
      <RoutedPage />
    </AppShell>
  ),
}

export const LabHidPages: Story = {
  render: () => (
    <AppShell
      data={{
        ...shellData,
        hiddenPages: ['shipments', 'incidents', 'registry', 'pipelines'],
      }}
    >
      <RoutedPage />
    </AppShell>
  ),
}
