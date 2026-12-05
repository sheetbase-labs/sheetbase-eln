import { eventLabel } from './event-names'

export type NotificationChannelType = 'webhook' | 'teams' | 'email'

export interface PipelineRunNotificationResult {
  rowCount?: number | null
  outputDatasetId?: string | null
  outputDatasetVersionId?: string | null
  outputLabel?: string | null
}

export interface PipelineRunNotification {
  schemaVersion: string
  eventType: string
  eventId: string
  workspaceId: string
  runId: string
  definitionVersionId: string
  data?: unknown

  result: PipelineRunNotificationResult
}

export interface TeamsMessageFact {
  name: string
  value: string
}

export interface TeamsMessageCard {
  '@type': 'MessageCard'
  '@context': string
  summary: string
  title: string
  facts?: TeamsMessageFact[]
  text: string
}

export interface EmailMessage {
  subject: string
  body: string
}

export interface EventMessage {
  title: string
  body: string
}

export function teamsMessageCard(
  payload: PipelineRunNotification,
  options: { title?: string } = {},
): TeamsMessageCard {
  const label =
    payload.result.outputLabel ?? payload.result.outputDatasetId ?? null

  const facts: TeamsMessageFact[] = [{ name: 'Run', value: payload.runId }]

  if (label) facts.push({ name: 'Output', value: label })

  if (payload.result.rowCount != null)
    facts.push({ name: 'Rows', value: String(payload.result.rowCount) })

  return {
    '@type': 'MessageCard',
    '@context': 'https://schema.org/extensions',
    summary: options.title ?? 'Pipeline run completed',
    title: options.title ?? 'Pipeline run completed',
    facts,
    text: `Pipeline run ${payload.runId} completed.`,
  }
}

export function channelBody(
  channelType: string | null | undefined,
  payload: PipelineRunNotification,
  options: { title?: string } = {},
): string {
  if (channelType === 'teams')
    return JSON.stringify(teamsMessageCard(payload, options))

  return JSON.stringify(payload)
}

export function emailMessage(
  payload: PipelineRunNotification,
  options: { title?: string } = {},
): EmailMessage {
  const subject = options.title ?? 'Pipeline run completed'
  const lines = [`Run ${payload.runId} completed.`]

  const label =
    payload.result.outputLabel ?? payload.result.outputDatasetId ?? null

  if (label) lines.push(`Output: ${label}`)

  if (payload.result.rowCount != null)
    lines.push(`Rows: ${payload.result.rowCount}`)

  return { subject, body: lines.join('\n') }
}

export interface EventNotification {
  eventType: string
  createdAt: string
}

export function eventMessage(
  event: EventNotification,
  appUrl: string,
): EventMessage {
  const title = eventLabel(event.eventType)
  const when = new Date(event.createdAt)

  const lines = [
    title,
    Number.isNaN(when.getTime())
      ? null
      : `When: ${when.toISOString().replace('T', ' ').slice(0, 16)} UTC`,
    `Open Sheetbase: ${appUrl}`,
  ]

  return { title, body: lines.filter(Boolean).join('\n') }
}

export function eventTeamsCard(
  event: EventNotification,
  appUrl: string,
): TeamsMessageCard {
  const { title, body } = eventMessage(event, appUrl)

  return {
    '@type': 'MessageCard',
    '@context': 'https://schema.org/extensions',
    summary: title,
    title,
    text: body.split('\n').slice(1).join('  \n'),
  }
}
