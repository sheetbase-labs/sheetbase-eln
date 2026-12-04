import { useEffect } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { ChangeReasonDialog } from '#/components/shell/change-reason-dialog'
import { CalibrationOverdueNotice } from '#/components/instruments/calibration-overdue'
import { InstrumentGateSetting } from '#/components/settings/instrument-gate-setting'
import { SubmitReadinessSetting } from '#/components/settings/submit-readiness-setting'
import { Button } from '#/components/ui/button'
import { askForChangeReason } from '#/lib/change-reason'
import { adminQueryKeys } from '#/lib/workspace-admin'
import { screenQueryClient } from './screen-stories'

const WORKSPACE_ID = '0198d970-e266-4000-8000-0000000000w1'

const meta = {
  title: 'Settings/Enforced',
  decorators: [
    (Story) => (
      <div className="w-[760px] max-w-full">
        <Story />
      </div>
    ),
  ],
} satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

function gateProvider(
  instrumentGateMode: 'off' | 'warn' | 'block',
  submitReadinessMode: 'off' | 'warn' | 'block' = 'warn',
) {
  const client = screenQueryClient({
    data: [
      {
        key: adminQueryKeys.settings(WORKSPACE_ID),
        value: { instrumentGateMode, submitReadinessMode },
      },
    ],
  })

  return (Story: () => React.ReactNode) => (
    <QueryClientProvider client={client}>
      <Story />
    </QueryClientProvider>
  )
}

export const InstrumentRuleWarn: Story = {
  decorators: [gateProvider('warn')],
  render: () => <InstrumentGateSetting workspaceId={WORKSPACE_ID} canManage />,
}

export const InstrumentRuleBlock: Story = {
  decorators: [gateProvider('block')],
  render: () => <InstrumentGateSetting workspaceId={WORKSPACE_ID} canManage />,
}

export const SubmitReadinessWarn: Story = {
  decorators: [gateProvider('warn', 'warn')],
  render: () => <SubmitReadinessSetting workspaceId={WORKSPACE_ID} canManage />,
}

export const SubmitReadinessBlock: Story = {
  decorators: [gateProvider('warn', 'block')],
  render: () => <SubmitReadinessSetting workspaceId={WORKSPACE_ID} canManage />,
}

export const CalibrationNoticeFlagged: Story = {
  render: () => (
    <CalibrationOverdueNotice
      instrumentName="HPLC-02"
      gateMode="warn"
      action={<Button size="sm">Record calibration</Button>}
    />
  ),
}

export const CalibrationNoticeRefused: Story = {
  render: () => (
    <CalibrationOverdueNotice instrumentName="HPLC-02" gateMode="block" />
  ),
}

function OpenOnMount() {
  useEffect(() => {
    void askForChangeReason()
  }, [])

  return <ChangeReasonDialog />
}

export const ChangeReasonPrompt: Story = {
  render: () => <OpenOnMount />,
}
