import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { Button } from '#/components/ui/button'
import { SampleHoldMeter } from '#/components/samples/sample-hold-meter'
import { SampleLabelCard } from '#/components/samples/sample-label-card'
import { SampleRecentHistory } from '#/components/samples/sample-recent-history'
import { SampleStateBanner } from '#/components/samples/sample-state-banner'
import { UsageBalanceBar } from '#/components/samples/sample-usage'
import type { SampleEvent, SampleRecord } from '#/lib/samples'

const SAMPLE_ID = '0198d970-e266-4000-8000-0000000005a1'
const NOW = new Date('2026-09-25T00:00:00.000Z')
const CREATED = '2026-09-20T00:00:00.000Z'

const meta = {
  title: 'Samples/Inspector surfaces',
  decorators: [
    (Story) => (
      <div className="w-[720px] max-w-full">
        <Story />
      </div>
    ),
  ],
} satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

export const HoldMeter: Story = {
  render: () => (
    <SampleHoldMeter
      now={NOW}
      record={{
        createdAt: CREATED,
        properties: { holdCondition: '2–8 °C', holdUntil: '2026-10-04' },
      }}
    />
  ),
}

export const HoldMeterExpired: Story = {
  render: () => (
    <SampleHoldMeter
      now={new Date('2026-10-10T00:00:00.000Z')}
      record={{
        createdAt: CREATED,
        properties: { holdCondition: '2–8 °C', holdUntil: '2026-10-04' },
      }}
    />
  ),
}

export const HoldMeterNoWindow: Story = {
  render: () => <SampleHoldMeter now={NOW} record={{ createdAt: CREATED }} />,
}

const labelRecord = {
  identifier: 'SMP-2231',
  title: 'Harvest lot HL-0934',
  sampleType: 'Cell harvest',
  barcode: 'SMP-LVV-0020',
  customFields: { batch: 'HL-0934' },
  createdAt: CREATED,
  properties: { holdCondition: '2–8 °C', holdUntil: '2026-10-04' },
}

export const LabelCard: Story = {
  render: () => (
    <SampleLabelCard host="app.sheetbase.test" record={labelRecord} />
  ),
}

export const LabelCardNoCode: Story = {
  render: () => <SampleLabelCard host="" record={labelRecord} />,
}

export const LabelCardIdentifierOnly: Story = {
  render: () => (
    <SampleLabelCard
      host="app.sheetbase.test"
      record={{ identifier: 'SMP-2232', customFields: {} }}
    />
  ),
}

function sample(overrides: Partial<SampleRecord> = {}): SampleRecord {
  return {
    id: SAMPLE_ID,
    projectId: '0198d970-e266-4000-8000-000000000009',
    kind: 'sample',
    identifier: 'SMP-2220',
    title: 'pAAV9-RC, lot P-117',
    status: 'available',
    tags: [],
    structureVersion: 1,
    metadataVersion: 3,
    createdAt: '2026-09-16T00:00:00.000Z',
    updatedAt: '2026-09-16T11:20:00.000Z',
    archivedAt: null,
    deletedAt: null,
    createdByUserId: 'u-1',
    updatedByUserId: null,
    properties: {},
    customFields: {},
    lockedAt: null,
    lockedByRevisionId: null,
    sampleType: 'Plasmid',
    quantity: 12.5,
    quantityUnit: 'mg',
    storageLocation: 'F-3',
    barcode: null,
    lowStockThreshold: null,
    notes: null,
    holdCondition: null,
    holdStartedAt: null,
    holdDurationDays: null,
    holdUntil: null,
    allowedUseExperimentIds: null,
    quarantineReason: null,
    quarantinedAt: null,
    disposalReason: null,
    disposedAt: null,
    releasedAt: null,
    releaseChecks: null,
    ...overrides,
  }
}

function event(overrides: Partial<SampleEvent> = {}): SampleEvent {
  return {
    id: 'evt-1',
    recordId: SAMPLE_ID,
    operation: 'edit',
    quantityDelta: null,
    quantityBefore: null,
    quantityAfter: null,
    quantityUnit: null,
    fromLocation: null,
    toLocation: null,
    actorUserId: 'u-1',
    purposeRecordId: null,
    notes: null,
    createdAt: '2026-09-22T09:15:00.000Z',
    ...overrides,
  }
}

const consumeEvent = event({
  id: 'evt-consume',
  operation: 'consume',
  quantityDelta: -10350,
  quantityBefore: 14950,
  quantityAfter: 4600,
  quantityUnit: 'mL',
  actorUserId: 'u-gareth',
  notes: 'Final harvest draw',
  createdAt: '2026-09-23T09:15:00.000Z',
})

export const StateBannerQuarantined: Story = {
  render: () => (
    <SampleStateBanner
      sample={sample({
        status: 'quarantined',
        quarantineReason: 'Endotoxin pending',
        quarantinedAt: '2026-09-24T08:00:00.000Z',
      })}
      action={<Button size="sm">View release checks</Button>}
    />
  ),
}

export const StateBannerHoldExceeded: Story = {
  render: () => (
    <SampleStateBanner
      sample={sample({
        status: 'hold_exceeded',
        holdStartedAt: '2026-09-15T00:00:00.000Z',
        holdDurationDays: 7,
        holdCondition: '2–8 °C',
        allowedUseExperimentIds: ['exp-1'],
      })}
    />
  ),
}

export const StateBannerExpired: Story = {
  render: () => (
    <SampleStateBanner
      sample={sample({
        status: 'expired',
        properties: { expiryDate: '2026-09-24' },
      })}
    />
  ),
}

export const StateBannerConsumed: Story = {
  render: () => (
    <SampleStateBanner
      sample={sample({ status: 'consumed' })}
      events={[consumeEvent]}
      userName={(userId) => (userId === 'u-gareth' ? 'Gareth P.' : null)}
    />
  ),
}

export const StateBannerDisposed: Story = {
  render: () => (
    <SampleStateBanner
      sample={sample({
        status: 'disposed',
        disposalReason: 'Expired stock removed from the cold room',
        disposedAt: '2026-09-26T10:00:00.000Z',
      })}
    />
  ),
}

export const StateBannerNormal: Story = {
  render: () => (
    <div className="flex flex-col gap-2">
      <SampleStateBanner sample={sample()} />
      <p className="m-0 text-caption text-fg-muted">
        No banner is rendered: an available sample has no lifecycle state to
        report.
      </p>
    </div>
  ),
}

const historyEvents: SampleEvent[] = [
  event({
    id: 'evt-print',
    operation: 'print',
    actorUserId: 'u-ada',
    createdAt: '2026-09-21T08:00:00.000Z',
  }),
  event({
    id: 'evt-transfer',
    operation: 'transfer',
    fromLocation: 'F-1 shelf 2',
    toLocation: 'F-2 box 14 A1',
    actorUserId: 'u-ada',
    createdAt: '2026-09-22T14:05:00.000Z',
  }),
  consumeEvent,
]

function actorLabel(entry: SampleEvent): string | null {
  if (entry.actorUserId === 'u-gareth') return 'Gareth P.'

  if (entry.actorUserId === 'u-ada') return 'Ada S.'

  return null
}

export const RecentHistory: Story = {
  render: () => (
    <SampleRecentHistory events={historyEvents} actorLabel={actorLabel} />
  ),
}

export const RecentHistoryLimited: Story = {
  render: () => (
    <SampleRecentHistory
      events={historyEvents}
      actorLabel={actorLabel}
      limit={2}
    />
  ),
}

export const RecentHistoryEmpty: Story = {
  render: () => <SampleRecentHistory events={[]} actorLabel={actorLabel} />,
}

export const RecentHistoryUnknownActor: Story = {
  render: () => (
    <SampleRecentHistory events={[consumeEvent]} actorLabel={() => null} />
  ),
}

const balances = {
  sampleRecordId: SAMPLE_ID,
  unit: 'mL',
  current: 4600,
  used: 10400,
  reserved: 3000,
  free: 1600,
}

export const Usage: Story = {
  render: () => <UsageBalanceBar balances={balances} />,
}

export const UsageNoBalance: Story = {
  render: () => <UsageBalanceBar balances={null} />,
}
