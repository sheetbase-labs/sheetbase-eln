import type { DataClient } from '../data-client'
import { fetchAuditEvents } from '../audit-history'
import type { AuditEventWire } from '../audit-history'

export type ExtensionHistoryKind =
  'lifecycle' | 'invocation' | 'credential' | 'other'

export interface ExtensionHistoryEntry {
  event: AuditEventWire
  kind: ExtensionHistoryKind
}

export async function fetchExtensionHistory(
  client: DataClient,
  extensionId: string,
  limit = 50,
): Promise<ExtensionHistoryEntry[]> {
  const [lifecycle, attributed] = await Promise.all([
    fetchAuditEvents(client, {
      entityType: 'extension',
      object: extensionId,
      limit,
    }),
    fetchAuditEvents(client, { object: extensionId, limit }),
  ])

  const seen = new Set<string>()
  const merged: AuditEventWire[] = []

  for (const event of [...lifecycle.events, ...attributed.events]) {
    if (seen.has(event.id)) continue
    seen.add(event.id)
    merged.push(event)
  }

  merged.sort((a, b) => b.sequence - a.sequence)

  return merged.slice(0, limit).map((event) => ({
    event,
    kind: classifyExtensionHistoryEvent(event, extensionId),
  }))
}

export function classifyExtensionHistoryEvent(
  event: AuditEventWire,
  extensionId: string,
): ExtensionHistoryKind {
  if (event.entityType === 'extension' && event.entityUuid === extensionId) {
    return 'lifecycle'
  }

  if (event.entityType === 'api_credential') return 'credential'

  const payload = event.payload

  if (
    payload['extension_id'] === extensionId ||
    payload['extensionId'] === extensionId
  ) {
    return 'invocation'
  }

  return 'other'
}

export function describeExtensionHistoryEvent(
  entry: ExtensionHistoryEntry,
): string {
  const { event, kind } = entry

  if (kind === 'lifecycle') {
    switch (event.operation) {
      case 'create':
        return 'Installed'
      case 'delete':
        return 'Removed'
      case 'update':
        return 'Updated (enabled, disabled, or manifest change)'
      default:
        return `Lifecycle: ${event.operation}`
    }
  }

  if (kind === 'credential') {
    return event.operation === 'revoke'
      ? 'Extension credential revoked'
      : `Extension credential ${event.operation}`
  }

  if (kind === 'invocation') {
    return `Extension-attributed ${event.entityType} ${event.operation}`
  }

  return `${event.entityType} ${event.operation}`
}

export const extensionHistoryQueryKeys = {
  history: (extensionId: string) =>
    ['extensions', extensionId, 'history'] as const,
}
