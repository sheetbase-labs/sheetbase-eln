import { t } from '#/copy'

import { DataClientError } from './data-client'
import { gateRefusal } from './experiment-gates'

// The server's own words, when they are a sentence a person can read; the
// terse ones it sends ("record is locked", "step not found") are put into
// plain words, and anything else falls back to what the screen says.
export function refusalReason(error: Error, fallback: string): string {
  const gate = gateRefusal(error)

  if (gate) return gate.message

  if (!(error instanceof DataClientError)) return fallback

  const text = error.message.trim()

  if (error.code === 'stale_version' || error.code === 'SB001')
    return t('notebook.refusal.changedElsewhere')

  if (/archived/i.test(text)) return t('notebook.refusal.archived')

  if (/\blocked\b/i.test(text)) return t('notebook.refusal.locked')

  if (error.code === 'permission_denied' || /not found/i.test(text))
    return t('notebook.refusal.noPermission')

  return /^[A-Z].{20,}[.!]$/.test(text) ? text : fallback
}
