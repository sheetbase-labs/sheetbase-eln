import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { HomeDay } from '#/components/home/home-day'
import { HomeProjects } from '#/components/home/home-projects'
import { HomeQueue } from '#/components/home/home-queue'
import { HomeTaskIcon } from '#/components/home/home-task-icon'
import { toCalendarBooking } from '#/lib/calendar'
import type { CalendarBooking } from '#/lib/calendar'
import { homeTasks, projectLanes } from '#/lib/home-plan'
import type { HomeExperiment, HomeWork } from '#/lib/home-plan'
import { screenRoutes } from './screen-stories'

const meta = {
  title: 'Home/Views',
  parameters: {
    layout: 'fullscreen',
    tanstack: {
      router: {
        route: screenRoutes('/', [
          '/inbox',
          '/schedule',
          '/projects/$projectId',
          '/projects/$projectId/experiments',
          '/projects/$projectId/milestones',
          '/records/$recordId',
          '/review/$revisionId',
          '/materials/$materialId',
          '/instruments/$instrumentId',
        ]),
        path: '/',
      },
    },
  },
  decorators: [
    (Story) => (
      <div className="flex h-[720px] w-[1100px] max-w-full flex-col">
        <Story />
      </div>
    ),
  ],
} satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

const now = new Date('2026-10-14T09:30:00Z')
const timeZone = 'Europe/London'
const userId = 'gareth'

const experiment = (
  id: string,
  title: string,
  plannedEnd: string,
  overrides: Partial<HomeExperiment> = {},
): HomeExperiment => ({
  id,
  identifier: id,
  title,
  status: 'in_progress',
  projectId: 'aav9',
  plannedEnd,
  createdAt: '2026-10-05T09:00:00Z',
  createdBy: userId,
  ...overrides,
})

const work: HomeWork = {
  reviews: [
    {
      id: 'submission-1',
      revisionId: 'revision-1',
      identifier: 'EXP-0131',
      title: 'Day 7 stability pull, 2–8 °C',
      submittedByName: 'Priya S.',
      dueAt: '2026-10-15T12:00:00Z',
    },
  ],
  datasetIssues: [],
  materials: [
    {
      recordId: 'material-1',
      identifier: 'MAT-0420',
      title: 'Filter train C, single-stage depth',
      dueAt: '2026-10-19T12:00:00Z',
      reason: 'Lot expiring',
    },
  ],
  experiments: [
    experiment('EXP-0142', 'Depth filter screening', '2026-10-12'),
    experiment('EXP-0145', '50 L confirmation run', '2026-10-24'),
    experiment('EXP-0128', 'Expansion media A vs B', '2026-10-20', {
      projectId: 'cart',
      createdBy: 'mei',
    }),
  ],
  milestones: [
    {
      id: 'milestone-1',
      title: 'Upstream process locked',
      projectId: 'aav9',
      done: true,
      dueAt: '2026-10-07T12:00:00Z',
    },
    {
      id: 'milestone-2',
      title: 'Clarification train selected',
      projectId: 'aav9',
      done: false,
      dueAt: '2026-10-19T12:00:00Z',
    },
  ],
  projects: [
    { id: 'aav9', title: 'AAV9 process transfer' },
    { id: 'cart', title: 'CAR-T expansion media screen' },
  ],
  userId,
  now,
  timeZone,
}

const booking = (
  id: string,
  title: string,
  from: string,
  to: string,
): CalendarBooking =>
  toCalendarBooking({
    id,
    workspace_id: 'workspace-1',
    resource_id: 'reader',
    project_id: null,
    title,
    status: 'confirmed',
    all_day: false,
    starts_at: from,
    ends_at: to,
    timezone: timeZone,
    location: null,
    color: null,
    notes: null,
    linked_experiment_record_id: null,
    linked_experiment_identifier: null,
    linked_experiment_title: null,
    metadata_version: 1,
    cancelled_at: null,
    created_at: from,
    updated_at: from,
    created_by_user_id: null,
    updated_by_user_id: null,
  })

const tasks = homeTasks(work)

/** Too narrow for the page beside the list, as on a phone: rows are links. */
export const WorkQueue: Story = {
  render: () => (
    <div className="flex h-full w-[390px]">
      <HomeQueue tasks={tasks} recents={[]} reviewCount={3} />
    </div>
  ),
}

export const NothingWaiting: Story = {
  render: () => <HomeQueue tasks={[]} recents={[]} reviewCount={0} />,
}

export const DayPlanner: Story = {
  render: () => (
    <HomeDay
      tasks={tasks}
      bookings={[
        booking(
          'elisa',
          'ELISA plate 4, capsid titre',
          '2026-10-14T10:30:00Z',
          '2026-10-14T11:30:00Z',
        ),
        booking(
          'ddpcr',
          'ddPCR, harvest timing samples',
          '2026-10-14T11:00:00Z',
          '2026-10-14T14:00:00Z',
        ),
      ]}
      describe={(item) => ({
        mine: item.id === 'elisa',
        resource: 'Plate reader PR-01',
        person: 'Tom H.',
      })}
      freeNow={[
        {
          id: 'ambr',
          displayId: 'INS-0008',
          name: 'Ambr 250, bay 2',
          label: 'Free all day',
        },
      ]}
      now={now}
      timeZone={timeZone}
    />
  ),
}

export const ProjectTimeline: Story = {
  render: () => (
    <HomeProjects
      lanes={projectLanes(work)}
      now={now}
      timeZone={timeZone}
      userId={userId}
    />
  ),
}

export const TaskIcons: Story = {
  render: () => (
    <div className="flex gap-3 p-4">
      <HomeTaskIcon kind="review" />
      <HomeTaskIcon kind="dataset" />
      <HomeTaskIcon kind="material" />
      <HomeTaskIcon kind="milestone" />
      <HomeTaskIcon kind="experiment" />
    </div>
  ),
}
