/**
 * Webhook, live feed and pipeline events for backups. Each is a
 * `workspace_settings` change told apart by its `effect`. A failed or late
 * backup is also a notification to the owners and admins (bell, email, phone).
 */
import { WEBHOOK_SSE_PIPELINE } from '../define'
import type { EventCatalogueEntry } from '#/lib/event-catalogue'

const entry = (
  name: string,
  summary: string,
  effect: string,
  notes: string,
  pipelineStarts = true,
): EventCatalogueEntry => ({
  name,
  family: 'administration',
  summary,
  producer: {
    entityType: 'workspace_settings',
    operation: 'update',
    when: { key: 'effect', equals: `backup_${effect}` },
  },
  wireName: name,
  status: 'stable',
  introducedIn: 'backups-01',
  consumers: pipelineStarts
    ? WEBHOOK_SSE_PIPELINE
    : { webhook: true, sse: true, pipeline: false },
  notes,
})

export const BACKUP_EVENTS: readonly EventCatalogueEntry[] = Object.freeze([
  entry(
    'workspace.backup.settings_changed',
    'The backup schedule was changed.',
    'settings',
    'The payload carries `enabled`, `frequency` and `keepCount`.',
    false,
  ),
  entry(
    'workspace.backup.succeeded',
    'A backup finished and was verified in storage.',
    'succeeded',
    'The entity is the backup. Send this to a heartbeat monitor: when it stops arriving, backups have stopped.',
  ),
  entry(
    'workspace.backup.failed',
    'A backup failed.',
    'failed',
    'The payload carries the reason in `message`. Repeats are held back for a day.',
  ),
  entry(
    'workspace.backup.overdue',
    'No backup has finished within the schedule.',
    'overdue',
    'The payload carries when the last good one finished in `message`. Repeats are held back for a day.',
  ),
  entry(
    'workspace.backup.target_changed',
    'Where backups are sent was changed.',
    'target_changed',
    'The payload names the new bucket in `message`; the keys are never in an event.',
    false,
  ),
])

export const BACKUP_EVENT_LABELS: Readonly<Record<string, string>> =
  Object.freeze({
    'workspace.backup.settings_changed': 'The backup schedule changes',
    'workspace.backup.succeeded': 'A backup finishes',
    'workspace.backup.failed': 'A backup fails',
    'workspace.backup.overdue': 'Backups are overdue',
    'workspace.backup.target_changed': 'Where backups go changes',
  })
