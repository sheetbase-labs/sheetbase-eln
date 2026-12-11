import type { Meta, StoryObj } from '@storybook/tanstack-react'
import { MoveDateDialog } from '#/components/projects/milestone-move-dialog'
import type { StudyTask } from '#/lib/planner'

const TASK = {
  id: 'task-1',
  workspaceId: 'workspace-1',
  workstreamId: null,
  projectId: null,
  studyRecordId: 'study-1',
  title: 'Clarification screen read out',
  description: null,
  taskType: 'milestone',
  status: 'in_progress',
  priority: 'medium',
  startsAt: null,
  endsAt: null,
  dueAt: '2026-12-18T00:00:00Z',
  timezone: 'Europe/London',
  position: 0,
  color: null,
  progressPercent: 0,
  linkedExperimentRecordId: null,
  linkedExperimentIdentifier: null,
  linkedExperimentTitle: null,
  linkedProtocolRecordId: null,
  linkedProtocolIdentifier: null,
  approvalRequired: false,
  approvalStatus: 'not_required',
  clientVisible: false,
  sharedSince: null,
  clientVisibleReason: null,
  tags: [],
  metadataVersion: 1,
  createdAt: '2026-10-05T09:00:00Z',
  updatedAt: '2026-10-05T09:00:00Z',
  assignments: [],
  resources: [],
  deliverables: [],
} satisfies StudyTask

const meta = {
  title: 'Projects/Milestone move date dialog',
  component: MoveDateDialog,
  args: {
    task: TASK,
    busy: false,
    onClose: () => undefined,
    onSubmit: () => undefined,
  },
} satisfies Meta<typeof MoveDateDialog>

export default meta

type Story = StoryObj<typeof meta>

/** A study's milestone: a date and a reason, nobody to tell. */
export const Study: Story = {}

/** A project milestone shared with a client: the client can be told. */
export const SharedWithClient: Story = {
  args: {
    task: { ...TASK, projectId: 'project-1', clientVisible: true },
    clientLabel: 'Acme Bio',
  },
}
