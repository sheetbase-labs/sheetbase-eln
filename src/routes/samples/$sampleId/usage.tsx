import { createFileRoute } from '@tanstack/react-router'

import { UsageBalanceBar } from '#/components/samples/sample-usage'
import { useSampleActions } from '#/components/samples/quantity-actions'

import { useSampleUsage } from './-sample-usage-data'
import { LinkedExperimentsSection, UsageSection } from './-sample-usage-table'

export const Route = createFileRoute('/samples/$sampleId/usage')({
  component: SampleUsage,
})

function SampleUsage() {
  const { sampleId } = Route.useParams()
  const actions = useSampleActions()
  const usage = useSampleUsage(sampleId)

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-[26px] px-4 py-[22px] md:px-8">
      <UsageSection
        rows={usage.rows}
        rowCount={usage.rowCount}
        experimentById={usage.experimentById}
        actions={actions}
        cancelling={usage.cancelling}
      />

      <LinkedExperimentsSection
        experiments={usage.linkedExperiments.data ?? []}
      />

      <UsageBalanceBar balances={usage.balances.data ?? null} />
    </div>
  )
}
