import { z } from 'zod'

import { t } from '#/copy'
import type { AgentSystem, LiveSourceInput, RobotInput } from './agent-package'

export interface AgentStatus {
  downloaded: boolean

  lastSeenAt: string | null

  running: boolean
}

const agentStatusSchema = z.object({
  downloaded: z.boolean(),
  lastSeenAt: z.string().nullable(),
  running: z.boolean(),
}) satisfies z.ZodType<AgentStatus>

const agentFailureSchema = z.object({
  error: z.object({ message: z.string() }),
})

export const agentQueryKeys = {
  liveStatus: (instrumentId: string) =>
    ['instrument-live', 'agent', instrumentId] as const,
  robotStatus: (instrumentId: string) =>
    ['instrument-robot', 'agent', instrumentId] as const,
  status: (connectorId: string) =>
    ['instrument-intake', 'agent', connectorId] as const,
}

async function failure(response: Response): Promise<Error> {
  const body = agentFailureSchema.safeParse(
    await response.json().catch(() => null),
  )

  return new Error(
    body.success
      ? body.data.error.message
      : t('library.instruments.agent.cantDownload'),
  )
}

export async function fetchAgentStatus(
  connectorId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<AgentStatus> {
  const response = await fetchImpl(
    `/api/connectors/agent?connector=${encodeURIComponent(connectorId)}`,
    { credentials: 'same-origin' },
  )

  if (!response.ok) throw await failure(response)

  return agentStatusSchema.parse(await response.json())
}

export async function fetchLiveAgentStatus(
  instrumentId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<AgentStatus> {
  const response = await fetchImpl(
    `/api/connectors/agent?instrument=${encodeURIComponent(instrumentId)}`,
    { credentials: 'same-origin' },
  )

  if (!response.ok) throw await failure(response)

  return agentStatusSchema.parse(await response.json())
}

export async function fetchRobotAgentStatus(
  instrumentId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<AgentStatus> {
  const response = await fetchImpl(
    `/api/connectors/agent?robot=${encodeURIComponent(instrumentId)}`,
    { credentials: 'same-origin' },
  )

  if (!response.ok) throw await failure(response)

  return agentStatusSchema.parse(await response.json())
}

export async function downloadRobotAgent(
  input: { instrumentId: string; system: AgentSystem; robot: RobotInput },
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  return downloadZip(input, fetchImpl)
}

export async function downloadAgent(
  input: { connectorId: string; system: AgentSystem; folder: string },
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  return downloadZip(input, fetchImpl)
}

export async function downloadLiveAgent(
  input: {
    instrumentId: string
    system: AgentSystem
    live: LiveSourceInput[]
  },
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  return downloadZip(input, fetchImpl)
}

async function downloadZip(
  input:
    | Parameters<typeof downloadAgent>[0]
    | Parameters<typeof downloadLiveAgent>[0]
    | Parameters<typeof downloadRobotAgent>[0],
  fetchImpl: typeof fetch,
): Promise<string> {
  const response = await fetchImpl('/api/connectors/agent', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  })

  if (!response.ok) throw await failure(response)

  const fileName =
    /filename="([^"]+)"/.exec(
      response.headers.get('content-disposition') ?? '',
    )?.[1] ?? 'sheetbase-agent.zip'

  const url = URL.createObjectURL(await response.blob())
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.append(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)

  return fileName
}
