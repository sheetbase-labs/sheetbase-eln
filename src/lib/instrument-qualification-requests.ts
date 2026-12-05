import { z } from 'zod'

import type { DataClient } from './data-client'

const requestSchema = z.object({
  id: z.uuid(),
  instrument_id: z.string(),
  user_id: z.string(),
  note: z.string().nullable(),
  status: z.enum(['pending', 'granted', 'dismissed']),
  created_at: z.string(),
  updated_at: z.string(),
})

export type InstrumentQualificationRequest = z.infer<typeof requestSchema>

export function qualificationRequestsQueryKey(instrumentId: string) {
  return ['ui-port', 'instrument-qualification-requests', instrumentId] as const
}

export async function requestInstrumentQualification(
  client: DataClient,
  input: { instrumentId: string; note?: string },
): Promise<InstrumentQualificationRequest> {
  return requestSchema.parse(
    await client.rpc('request_instrument_qualification', {
      p_instrument_id: input.instrumentId,
      p_note: input.note?.trim() || null,
    }),
  )
}

export async function fetchOpenQualificationRequests(
  client: DataClient,
  instrumentId: string,
): Promise<InstrumentQualificationRequest[]> {
  return z
    .array(requestSchema)
    .parse(
      await client.list(
        'instrument_qualification_requests',
        `?instrument_id=eq.${encodeURIComponent(instrumentId)}&status=eq.pending&order=created_at.asc`,
      ),
    )
}

export async function dismissQualificationRequest(
  client: DataClient,
  requestId: string,
): Promise<void> {
  await client.rpc('dismiss_instrument_qualification_request', {
    p_request_id: requestId,
  })
}
