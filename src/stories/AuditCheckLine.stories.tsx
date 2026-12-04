import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { AuditCheckLine } from '#/components/review/audit-check-line'
import { auditVerificationKeys } from '#/lib/audit-verification-status'

import { holdRead, screenQueryClient } from './screen-stories'

const key = auditVerificationKeys.status

const verified = screenQueryClient({
  data: [
    {
      key,
      value: {
        ok: true,
        checkedAt: '2026-10-21T08:00:00Z',
        entriesChecked: 1280,
        signaturesChecked: 42,
        firstBadRevisionId: null,
      },
    },
  ],
})

const failed = screenQueryClient({
  data: [
    {
      key,
      value: {
        ok: false,
        checkedAt: '2026-10-21T08:00:00Z',
        entriesChecked: 1280,
        signaturesChecked: 42,
        firstBadRevisionId: 'revision-9',
      },
    },
  ],
})

const never = screenQueryClient({ data: [{ key, value: null }] })
const pending = screenQueryClient()

holdRead(pending, key)

// SAFETY: Storybook parameters are an untyped bag; every story below sets

const meta = {
  title: 'Review/Audit check line',
  component: AuditCheckLine,
  tags: ['autodocs'],
  args: { note: 'Signatures bind to the revision as it was when signed.' },
  decorators: [
    (Story, context) => (
      <QueryClientProvider
        client={
          context.parameters.client as ReturnType<typeof screenQueryClient>
        }
      >
        <div className="flex w-[480px] max-w-full flex-wrap items-center gap-2">
          <h3 className="m-0 text-body font-semibold">Signatures</h3>
          <Story />
        </div>
      </QueryClientProvider>
    ),
  ],
} satisfies Meta<typeof AuditCheckLine>

export default meta

type Story = StoryObj<typeof meta>

export const Verified: Story = { parameters: { client: verified } }

export const Failed: Story = { parameters: { client: failed } }

export const NeverChecked: Story = { parameters: { client: never } }

export const Loading: Story = { parameters: { client: pending } }
