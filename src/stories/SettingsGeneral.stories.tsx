import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'
import { expect, userEvent, within } from 'storybook/test'

import { ProjectChoicesSettings } from '#/components/settings/project-choices-settings'
import { SettingsGeneral } from '#/components/settings/settings-general'
import { workspaceGeneralQueryKey } from '#/lib/workspace-general'
import type { WorkspaceGeneral } from '#/lib/workspace-general'
import { sampleDataQueryKey } from '#/lib/sample-data'
import { holdRead, screenQueryClient } from './screen-stories'
import type { ReadSeed } from './screen-stories'

const WORKSPACE_ID = '0198d970-e266-4000-8000-0000000000w1'

const saved: WorkspaceGeneral = {
  name: 'TB-02 programme',
  site: 'Cambridge, UK',
  timezone: 'Europe/London',
  dateFormat: 'd MMM yyyy',
  numberFormat: 'decimal',
  publicationApprovalRequired: true,
  offlineEditingAllowed: false,
  requireChangeReason: false,
  lockOnSign: true,
  regulatedLab: false,
  specLimitsEnabled: false,
  retentionEnabled: false,
  projectChoices: { modalities: [], stages: [] },
  idPrefixes: {
    experiment: 'EXP',
    sample: 'SMP',
    dataset: 'DS',
    material: 'MAT',
  },
}

const meta = {
  title: 'Settings/General',
  decorators: [
    (Story) => (
      <div className="w-[880px] max-w-full">
        <Story />
      </div>
    ),
  ],
} satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

function provider(data: ReadSeed[], refused = false) {
  const client = screenQueryClient({ data })

  if (refused) holdRead(client, workspaceGeneralQueryKey, 'denied')

  return (Story: () => React.ReactNode) => (
    <QueryClientProvider client={client}>
      <Story />
    </QueryClientProvider>
  )
}

export const Saved: Story = {
  decorators: [provider([{ key: workspaceGeneralQueryKey, value: saved }])],
  render: () => <SettingsGeneral workspaceId={WORKSPACE_ID} />,
}

export const UnsavedEdit: Story = {
  decorators: [provider([{ key: workspaceGeneralQueryKey, value: saved }])],
  render: () => <SettingsGeneral workspaceId={WORKSPACE_ID} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(
      canvas.getByRole('textbox', { name: 'Site' }),
      ' — unit 4',
    )
    await expect(
      canvas.getByRole('button', { name: 'Save changes' }),
    ).toBeEnabled()
  },
}

export const InvalidTimeZone: Story = {
  decorators: [provider([{ key: workspaceGeneralQueryKey, value: saved }])],
  render: () => <SettingsGeneral workspaceId={WORKSPACE_ID} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const timezone = canvas.getByRole('textbox', { name: 'Time zone' })
    await userEvent.clear(timezone)
    await userEvent.type(timezone, 'Mars/Olympus')
    await expect(
      await canvas.findByText(
        'Enter a valid IANA time zone, such as Europe/London.',
      ),
    ).toBeInTheDocument()
    await expect(
      canvas.getByRole('button', { name: 'Save changes' }),
    ).toBeDisabled()
  },
}

export const ReadUnavailable: Story = {
  decorators: [provider([], true)],
  render: () => <SettingsGeneral workspaceId={WORKSPACE_ID} />,
}

export const SampleDataOffered: Story = {
  decorators: [
    provider([
      { key: workspaceGeneralQueryKey, value: saved },
      {
        key: sampleDataQueryKey(WORKSPACE_ID),
        value: {
          loaded: false,
          demoWorkspaceId: null,
          projectKey: 'virus-stability',
        },
      },
    ]),
  ],
  render: () => <SettingsGeneral workspaceId={WORKSPACE_ID} />,
}

export const SampleDataLoaded: Story = {
  decorators: [
    provider([
      { key: workspaceGeneralQueryKey, value: saved },
      {
        key: sampleDataQueryKey(WORKSPACE_ID),
        value: {
          loaded: true,
          demoWorkspaceId: 'demo-workspace',
          projectKey: 'virus-stability',
        },
      },
    ]),
  ],
  render: () => <SettingsGeneral workspaceId={WORKSPACE_ID} />,
}

export const ProjectChoices: Story = {
  render: () => (
    <ProjectChoicesSettings
      choices={{ modalities: [], stages: ['Plan', 'Run', 'Report'] }}
      disabled={false}
      onChange={() => undefined}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)

    // A list the lab has not set shows the defaults; one it has shows its own.
    await expect(canvas.getByRole('textbox', { name: 'Stage' })).toHaveValue(
      'Plan\nRun\nReport',
    )
    await expect(canvas.getByRole('textbox', { name: 'Modality' })).toHaveValue(
      expect.stringContaining('Small molecule'),
    )
  },
}
