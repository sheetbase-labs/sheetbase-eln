import { useState } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'
import { expect, screen, userEvent } from 'storybook/test'
import type { RowSelectionState, SortingState } from '@tanstack/react-table'

import { CompareDialog } from '#/components/reports/compare-dialog'
import { DownloadMenu } from '#/components/reports/download-menu'
import { EvidencePanel } from '#/components/reports/evidence-panel'
import {
  MakeReportButton,
  NewReportDialog,
} from '#/components/reports/new-report-dialog'
import { ReportEditor } from '#/components/reports/report-editor'
import { ReportSectionView } from '#/components/reports/report-section'
import type { ReportEditing } from '#/components/reports/report-section'
import { ReportsRegistryGrid } from '#/components/reports/reports-registry-grid'
import { SavedCopies } from '#/components/reports/saved-copies'
import {
  ComparisonTable,
  ResultTable,
} from '#/components/reports/section-content'
import {
  EmptyReport,
  SectionInserter,
} from '#/components/reports/section-inserter'
import { SubmittedExperimentsField } from '#/components/reports/submitted-experiments'
import { useSubmittedExperiments } from '#/components/reports/use-submitted-experiments'
import { TitleField } from '#/components/reports/title-field'
import { reportKeys } from '#/lib/reports'
import type { EvidenceRecord } from '#/lib/report-evidence'
import type {
  ReportDetail,
  ReportGeneration,
  ReportListRow,
  ReportSection,
} from '#/lib/reports'
import { screenQueryClient, screenRoutes, withApiReads } from './screen-stories'
import type { ReadSeed } from './screen-stories'

const RECORD_ID = '00000000-0000-4000-8000-00000000e701'
const DEFINITION_ID = '00000000-0000-4000-8000-00000000e702'
const WORKSPACE_ID = '00000000-0000-4000-8000-00000000e700'

const meta = {
  title: 'Reports/Report page parts',
  parameters: {
    tanstack: {
      router: {
        route: screenRoutes('/reports/$reportId', [
          '/reports',
          '/experiments/$expId',
          '/projects/$projectId',
        ]),
        path: '/reports/$reportId',
        params: { reportId: RECORD_ID },
      },
    },
  },
} satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

function inside(queryClient: QueryClient, width = 860) {
  return (Story: () => React.ReactNode) => (
    <QueryClientProvider client={queryClient}>
      <div style={{ width }} className="max-w-full">
        <Story />
      </div>
    </QueryClientProvider>
  )
}

const seeded = (data: ReadSeed[]) => screenQueryClient({ data })

const textSection: ReportSection = {
  id: 'sec-1',
  position: 1,
  title: 'Summary',
  description: 'Titre reached 4.2 g/L by day 10 in all four vessels.',
  sectionType: 'text',
  sourceType: 'free_text',
  sourceRevisionId: null,
  sourceRef: {},
  frozenPayload: {},
  validationStatus: 'valid',
  validationDetail: {},
}

const evidenceSection: ReportSection = {
  id: 'sec-2',
  position: 2,
  title: 'Run notes',
  description: null,
  sectionType: 'evidence',
  sourceType: 'notebook_block',
  sourceRevisionId: 'rev-1',
  sourceRef: {
    recordId: 'e-1',
    recordIdentifier: 'EXP-0117',
    blockId: 'blk-1',
    revisionVersion: 1,
  },
  frozenPayload: {
    block: {
      id: 'blk-1',
      type: 'rich_text',
      payload: {
        doc: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: 'Feed started at 48 h; no pH excursions recorded.',
                },
              ],
            },
          ],
        },
      },
    },
  },
  validationStatus: 'valid',
  validationDetail: {},
}

const comparison = {
  rows: [
    {
      recordId: 'e-1',
      identifier: 'EXP-0117',
      title: 'Harvest clarification',
      revisionVersion: 1,
      measured: 'Best flux',
      value: 39.1,
      unit: 'LMH',
      verdict: 'supported',
      conclusion: '300 L/m² is the better choice on flux.',
    },
    {
      recordId: 'e-2',
      identifier: 'EXP-0121',
      title: 'Hold-time check',
      revisionVersion: 2,
      measured: 'Titre after 72 h',
      value: 94,
      unit: '%',
      verdict: 'inconclusive',
      conclusion: 'Repeat with three lots.',
    },
  ],
}

const comparisonSection: ReportSection = {
  ...evidenceSection,
  id: 'sec-3',
  position: 3,
  title: 'Results compared',
  sectionType: 'table',
  sourceType: 'comparison',
  sourceRef: {},
  frozenPayload: { comparison },
}

const experiment: EvidenceRecord = {
  id: 'e-1',
  identifier: 'EXP-0117',
  title: 'Harvest clarification',
  kind: 'experiment',
  status: 'approved',
  revisionId: 'rev-2',
  version: 2,
  submittedAt: '2026-10-28T09:00:00Z',
  items: [
    {
      blockId: 'blk-1',
      type: 'rich_text',
      label: 'Run notes',
      detail: 'Feed started at 48 h',
      block: {
        id: 'blk-1',
        recordId: 'e-1',
        type: 'rich_text',
        payload: {},
        payloadSchemaVersion: 1,
        order: 0,
        version: 1,
      },
    },
    {
      blockId: 'blk-2',
      type: 'metric',
      label: 'Best flux',
      detail: '39.1 LMH',
      block: {
        id: 'blk-2',
        recordId: 'e-1',
        type: 'metric',
        payload: { label: 'Best flux', value: '39.1', unit: 'LMH' },
        payloadSchemaVersion: 1,
        order: 1,
        version: 1,
      },
    },
  ],
}

const nothing = () => {}

const editing: ReportEditing = {
  addText: nothing,
  pickResult: nothing,
  compare: nothing,
  addPlugin: null,
  latest: new Map([[experiment.id, experiment]]),
  edits: {
    retitle: nothing,
    rename: nothing,
    write: async () => {},
    move: nothing,
    remove: nothing,
    addText: nothing,
    addResult: nothing,
    compare: nothing,
    addWritten: nothing,
    update: nothing,
    insertAt: null,
    setInsertAt: nothing,
    newSectionId: null,
    addingResults: [],
  },
}

const submittedExperiments = [
  {
    id: 'e-1',
    identifier: 'EXP-0117',
    title: 'Harvest clarification',
    project_id: 'p-1',
  },
  {
    id: 'e-2',
    identifier: 'EXP-0121',
    title: 'Hold-time check',
    project_id: 'p-1',
  },
]

const submittedSeed: ReadSeed = {
  key: [...reportKeys.evidence('p-1'), 'submitted', undefined],
  value: submittedExperiments,
}

const writableProjects: ReadSeed[] = [
  {
    key: ['ui-port', 'writable-projects', 'projects'],
    value: [
      {
        id: 'p-1',
        title: 'Process Development',
        archived_at: null,
        status: 'active',
        display_id: 'PRJ-0001',
        stage: null,
        modality: null,
      },
    ],
  },
  {
    key: ['ui-port', 'writable-projects', 'access'],
    value: [{ project_id: 'p-1', can_edit: true, can_manage: true }],
  },
]

const report: ReportDetail = {
  definitionId: DEFINITION_ID,
  recordId: RECORD_ID,
  workspaceId: WORKSPACE_ID,
  projectId: 'p-1',
  projectTitle: 'Process Development',
  identifier: 'RPT-0004',
  title: 'Fed-batch titre summary',
  subtitle: 'Campaign 12',
  status: 'draft',
  version: 1,
  createdByUserId: 'u-1',
  createdAt: '2026-10-20T09:00:00Z',
  updatedAt: '2026-11-02T09:00:00Z',
  lockedAt: null,
  sections: [textSection, evidenceSection, comparisonSection],
}

const listRow = (n: number, over: Partial<ReportListRow>): ReportListRow => ({
  recordId: `rec-${n}`,
  definitionId: `def-${n}`,
  identifier: `RPT-000${n}`,
  title: 'Fed-batch titre summary',
  subtitle: null,
  status: 'draft',
  version: 1,
  projectId: 'p-1',
  projectTitle: 'Process Development',
  sectionCount: 3,
  lastGeneratedAt: null,
  createdByUserId: 'u-1',
  updatedAt: '2026-11-02T09:00:00Z',
  ...over,
})

function RegistryHarness({
  rows,
  isLoading = false,
}: {
  rows: ReportListRow[]
  isLoading?: boolean
}) {
  const [sorting, setSorting] = useState<SortingState>([])
  const [selection, setSelection] = useState<RowSelectionState>({})

  return (
    <ReportsRegistryGrid
      rows={rows}
      ownerLabel={() => 'Ada Okafor'}
      isLoading={isLoading}
      sorting={sorting}
      onSortingChange={setSorting}
      rowSelection={selection}
      onRowSelectionChange={setSelection}
      onOpen={() => {}}
    />
  )
}

export const RegistryList: Story = {
  render: () => (
    <RegistryHarness
      rows={[
        listRow(4, {}),
        listRow(3, {
          title: 'Stability readout, 6 months',
          status: 'approved',
          version: 2,
          lastGeneratedAt: '2026-10-28T09:00:00Z',
        }),
        listRow(2, { title: 'Media screen', status: 'in_review' }),
        listRow(1, { title: 'Old campaign', status: 'archived' }),
      ]}
    />
  ),
  decorators: [inside(seeded([]), 1000)],
}

export const RegistryEmpty: Story = {
  render: () => <RegistryHarness rows={[]} />,
  decorators: [inside(seeded([]), 1000)],
}

export const RegistryLoading: Story = {
  render: () => <RegistryHarness rows={[]} isLoading />,
  decorators: [inside(seeded([]), 1000)],
}

export const Editing: Story = {
  render: () => <ReportEditor report={report} editing={editing} />,
  decorators: [inside(seeded([]), 900)],
}

export const Reading: Story = {
  render: () => <ReportEditor report={report} editing={null} />,
  decorators: [inside(seeded([]), 900)],
}

export const EmptyDocument: Story = {
  render: () => (
    <ReportEditor report={{ ...report, sections: [] }} editing={editing} />
  ),
  decorators: [inside(seeded([]), 900)],
}

export const SectionWithNewerVersion: Story = {
  render: () => (
    <ReportSectionView
      section={evidenceSection}
      index={1}
      total={2}
      caption={undefined}
      editing={editing}
    />
  ),
  decorators: [inside(seeded([]), 760)],
}

export const SectionMissingSource: Story = {
  render: () => (
    <ReportSectionView
      section={{ ...evidenceSection, frozenPayload: {} }}
      index={1}
      total={2}
      caption={undefined}
      editing={null}
    />
  ),
  decorators: [inside(seeded([]), 760)],
}

export const Comparison: Story = {
  render: () => (
    <ComparisonTable label="Results compared" comparison={comparison} />
  ),
  decorators: [inside(seeded([]), 760)],
}

export const SubmittedTable: Story = {
  render: () => (
    <ResultTable
      label="Flux by load"
      grid={{
        columns: [
          { id: 'load', label: 'Load' },
          { id: 'flux', label: 'Flux (LMH)' },
        ],
        rows: [
          ['300 L/m²', '39.1'],
          ['600 L/m²', '28.4'],
        ],
        rowKeys: ['300', '600'],
      }}
    />
  ),
  decorators: [inside(seeded([]), 760)],
}

export const InsertHere: Story = {
  render: () => <SectionInserter index={0} inserts={editing} shown />,
  decorators: [inside(seeded([]), 760)],
  play: async () => {
    await userEvent.click(await screen.findByRole('button'))
    await expect(await screen.findByRole('menu')).toBeInTheDocument()
  },
}

export const NothingYet: Story = {
  render: () => <EmptyReport inserts={editing} />,
  decorators: [inside(seeded([]), 760)],
}

export const TitleOnThePage: Story = {
  render: () => <TitleField label="Title" value="Summary" onSave={nothing} />,
  decorators: [inside(seeded([]), 760)],
}

const panel = (
  <EvidencePanel
    projectId="p-1"
    sections={[evidenceSection]}
    edits={editing.edits}
  />
)

export const Results: Story = {
  render: () => panel,
  decorators: [
    inside(
      seeded([{ key: reportKeys.evidence('p-1'), value: [experiment] }]),
      300,
    ),
  ],
}

export const ResultsNoneSubmitted: Story = {
  render: () => panel,
  decorators: [
    inside(seeded([{ key: reportKeys.evidence('p-1'), value: [] }]), 300),
  ],
}

export const Download: Story = {
  render: () => <DownloadMenu onDownload={nothing} />,
  decorators: [inside(seeded([]), 200)],
  play: async () => {
    await userEvent.click(await screen.findByRole('button'))
    await expect(await screen.findByRole('menu')).toBeInTheDocument()
  },
}

export const Compare: Story = {
  render: () => (
    <CompareDialog
      projectId="p-1"
      chosen={[]}
      onClose={nothing}
      onCompare={nothing}
    />
  ),
  decorators: [inside(seeded([submittedSeed]))],
}

function ExperimentsField() {
  const [values, setValues] = useState(['e-1'])

  return (
    <SubmittedExperimentsField
      label="Start from experiments"
      hint="Their tables, charts and conclusions are added for you."
      submitted={useSubmittedExperiments('p-1')}
      values={values}
      onChange={setValues}
    />
  )
}

export const ChosenExperiments: Story = {
  render: () => <ExperimentsField />,
  decorators: [inside(seeded([submittedSeed]), 460)],
}

export const MakeFromSelection: Story = {
  render: () => (
    <MakeReportButton workspaceId={WORKSPACE_ID} recordIds={['e-1', 'e-2']} />
  ),
  decorators: [
    withApiReads('error'),
    inside(
      seeded([
        ...writableProjects,
        submittedSeed,
        {
          key: [...reportKeys.evidence(null), 'submitted', ['e-1', 'e-2']],
          value: submittedExperiments,
        },
      ]),
      240,
    ),
  ],
  play: async () => {
    await userEvent.click(await screen.findByRole('button'))
    await expect(await screen.findByRole('dialog')).toBeInTheDocument()
  },
}

export const NewReport: Story = {
  render: () => <NewReportDialog workspaceId={WORKSPACE_ID} />,
  decorators: [withApiReads('error'), inside(seeded(writableProjects), 240)],
  play: async () => {
    await userEvent.click(await screen.findByRole('button'))
    await expect(await screen.findByRole('dialog')).toBeInTheDocument()
  },
}

const generations: ReportGeneration[] = [
  {
    id: 'gen-2',
    reportVersion: 2,
    outputFormat: 'html',
    checksum: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
    sizeBytes: 48_200,
    actorUserId: 'u-1',
    generatedAt: '2026-10-28T09:00:00Z',
  },
  {
    id: 'gen-1',
    reportVersion: 1,
    outputFormat: 'html',
    checksum: '0f9e8d7c6b5a49382716f5e4d3c2b1a0',
    sizeBytes: 31_900,
    actorUserId: 'u-1',
    generatedAt: '2026-10-20T09:00:00Z',
  },
]

export const Copies: Story = {
  render: () => <SavedCopies copies={generations} />,
  decorators: [
    withApiReads('error'),
    inside(
      seeded([
        { key: ['user-names', ['u-1', 'u-1']], value: { 'u-1': 'Ada Okafor' } },
      ]),
      300,
    ),
  ],
}

export const CopiesNone: Story = {
  render: () => <SavedCopies copies={[]} />,
  decorators: [inside(seeded([]), 300)],
}
