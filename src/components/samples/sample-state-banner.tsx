import type { ReactNode } from 'react'

import { Banner } from '#/components/ui/alert'
import type { SampleEvent, SampleRecord } from '#/lib/samples'

import { describeSampleState } from './sample-state'

export function SampleStateBanner({
  sample,
  events,
  userName,
  action,
}: {
  sample: SampleRecord
  events?: SampleEvent[]
  userName?: (userId: string) => string | null
  action?: ReactNode
}) {
  const state = describeSampleState(sample, { events, userName })

  if (!state) return null

  return (
    <Banner tone={state.tone} title={state.title} action={action}>
      {state.body}
    </Banner>
  )
}
