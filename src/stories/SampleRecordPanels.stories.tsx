import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import {
  PrintLabelsDialog,
  SampleLabelSheet,
} from '#/components/samples/sample-label-sheet'
import {
  ReleaseChecksPanel,
  ReleaseChecksSummary,
} from '#/components/samples/release-checks-panel'
import { SampleInspector } from '#/components/samples/sample-inspector'
import { SampleWorkflowPanel } from '#/components/samples/sample-workflow-panel'
import { sampleQueryKeys } from '#/lib/samples'
import type { SampleReleaseCheckStatus } from '#/lib/samples'
import type { WorkflowEvent, WorkflowRun } from '#/lib/sample-workflows'
import { holdRead, screenQueryClient, screenRoutes } from './screen-stories'
import { SAMPLE_ID, sampleFixture } from './sample-fixtures'

const meta = {
  title: 'Samples/Record panels',
  parameters: {
    tanstack: {
      router: {
        route: screenRoutes('/samples', [
          '/samples/$sampleId',
          '/samples/$sampleId/lineage',
          '/samples/$sampleId/measurements',
          '/readings/new',
          '/experiments/$expId',
        ]),
        path: '/samples',
      },
    },
  },
  decorators: [
    (Story) => (
      <div className="w-[420px] max-w-full">
        <Story />
      </div>
    ),
  ],
} satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

const sample = sampleFixture()
const noop = () => {}

const inspectorClient = screenQueryClient({
  data: [
    {
      key: ['ui-port', 'sample-inspector', 'lineage', SAMPLE_ID],
      value: { nodes: [], edges: [] },
    },
    {
      key: ['ui-port', 'sample-inspector', 'citations', SAMPLE_ID],
      value: [
        { id: 'exp-1', identifier: 'EXP-0142', title: 'Depth filtration' },
      ],
    },
  ],
})

export const Inspector: Story = {
  render: () => (
    <QueryClientProvider client={inspectorClient}>
      <SampleInspector sample={sample} />
    </QueryClientProvider>
  ),
}

const loadingInspector = screenQueryClient()

holdRead(loadingInspector, [
  'ui-port',
  'sample-inspector',
  'lineage',
  SAMPLE_ID,
])

export const InspectorReadingLineage: Story = {
  render: () => (
    <QueryClientProvider client={loadingInspector}>
      <SampleInspector sample={sample} />
    </QueryClientProvider>
  ),
}

const run: WorkflowRun = {
  id: 'run-1',
  workflowId: 'wf-1',
  workflowName: 'Harvest release',
  stageId: 'st-2',
  stageName: 'Awaiting QC result',
  enteredAt: '2026-09-22T09:00:00.000Z',
  dueAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
  completedAt: null,
  moves: [
    { id: 'st-3', name: 'Released', requiredFields: [] },
    { id: 'st-4', name: 'Rejected', requiredFields: ['notes'] },
  ],
}

const events: WorkflowEvent[] = [
  {
    id: 'ev-2',
    from: 'Received',
    to: 'Awaiting QC result',
    notes: 'Sent to QC',
    actor: 'Dana Whitfield',
    at: '2026-09-22T09:00:00.000Z',
    automation: [],
  },
  {
    id: 'ev-1',
    from: null,
    to: 'Received',
    notes: null,
    actor: 'Dana Whitfield',
    at: '2026-09-20T08:00:00.000Z',
    automation: [
      { kind: 'set_field', outcome: 'done', message: 'Location set' },
    ],
  },
]

const workflowClient = screenQueryClient({
  data: [
    { key: ['sample-workflow-runs', SAMPLE_ID], value: [run] },
    { key: ['sample-workflow-events', SAMPLE_ID], value: events },
    {
      key: ['sample-workflows-startable', 'Cell harvest'],
      value: [{ id: 'wf-2', name: 'Stability pull' }],
    },
  ],
})

const idleWorkflowClient = screenQueryClient({
  data: [
    { key: ['sample-workflow-runs', SAMPLE_ID], value: [] },
    { key: ['sample-workflow-events', SAMPLE_ID], value: [] },
    {
      key: ['sample-workflows-startable', 'Cell harvest'],
      value: [{ id: 'wf-1', name: 'Harvest release' }],
    },
  ],
})

export const Workflow: Story = {
  render: () => (
    <QueryClientProvider client={workflowClient}>
      <SampleWorkflowPanel
        sampleId={SAMPLE_ID}
        sampleType="Cell harvest"
        canMove
      />
    </QueryClientProvider>
  ),
}

export const WorkflowStartable: Story = {
  render: () => (
    <QueryClientProvider client={idleWorkflowClient}>
      <SampleWorkflowPanel
        sampleId={SAMPLE_ID}
        sampleType="Cell harvest"
        canMove
      />
    </QueryClientProvider>
  ),
}

export const WorkflowReadOnly: Story = {
  render: () => (
    <QueryClientProvider client={workflowClient}>
      <SampleWorkflowPanel
        sampleId={SAMPLE_ID}
        sampleType="Cell harvest"
        canMove={false}
      />
    </QueryClientProvider>
  ),
}

const failing: SampleReleaseCheckStatus = {
  passed: false,
  ruleCount: 2,
  failedCount: 1,
  checks: [
    {
      key: 'viability',
      label: 'Viability at least 90 %',
      kind: 'min',
      passed: true,
      detail: null,
    },
    {
      key: 'endotoxin',
      label: 'Endotoxin below 5 EU/mL',
      kind: 'max',
      passed: false,
      detail: 'Latest reading 7.2 EU/mL',
    },
  ],
}

export const ReleaseChecksFailing: Story = {
  render: () => (
    <ReleaseChecksSummary
      status={failing}
      sampleId={SAMPLE_ID}
      measurementCount={2}
    />
  ),
}

export const ReleaseChecksPassing: Story = {
  render: () => (
    <ReleaseChecksSummary
      status={{
        passed: true,
        ruleCount: 1,
        failedCount: 0,
        checks: [{ ...failing.checks[0] }],
      }}
      sampleId={SAMPLE_ID}
      measurementCount={2}
    />
  ),
}

export const ReleaseChecksNotCheckedYet: Story = {
  render: () => (
    <ReleaseChecksSummary
      status={{
        passed: true,
        ruleCount: 1,
        failedCount: 0,
        checks: [{ ...failing.checks[0] }],
      }}
      sampleId={SAMPLE_ID}
      measurementCount={0}
    />
  ),
}

export const ReleaseChecksNone: Story = {
  render: () => (
    <ReleaseChecksSummary
      status={{ passed: true, ruleCount: 0, failedCount: 0, checks: [] }}
      sampleId={SAMPLE_ID}
    />
  ),
}

const checksClient = screenQueryClient({
  data: [{ key: sampleQueryKeys.releaseChecks(SAMPLE_ID), value: failing }],
})

export const ReleaseChecksLive: Story = {
  render: () => (
    <QueryClientProvider client={checksClient}>
      <ReleaseChecksPanel sampleId={SAMPLE_ID} measurementCount={2} />
    </QueryClientProvider>
  ),
}

const labelRecords = [1, 2, 3].map((n) => ({
  ...sample,
  id: `s-${n}`,
  identifier: `SMP-223${n}`,
}))

const labelClient = screenQueryClient({
  data: [{ key: ['label-templates', 'picker'], value: [] }],
})

export const PrintLabels: Story = {
  render: () => (
    <QueryClientProvider client={labelClient}>
      <PrintLabelsDialog
        open
        onOpenChange={noop}
        records={labelRecords}
        scope="the 3 samples shown"
      />
    </QueryClientProvider>
  ),
}

export const LabelSheet: Story = {
  render: () => (
    <div className="text-label text-fg-muted">
      <SampleLabelSheet records={labelRecords} host="sheetbase.example" />
      The label sheet is hidden on screen and shown only when printing.
    </div>
  ),
}
