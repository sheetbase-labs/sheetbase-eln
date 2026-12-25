import { t } from '#/copy'
import type { Tone } from '#/components/ui/status'
import { workflowStatusEntry } from '#/lib/workflow-words'
import { ladderTone, statusKey } from '#/lib/status-tone'

const WORDS = {
  draft: () => t('common.status.draft'),
  planned: () => t('common.status.planned'),
  scheduled: () => t('common.status.planned'),
  in_progress: () => t('common.status.inProgress'),
  running: () => t('common.status.running'),
  in_review: () => t('common.status.inReview'),
  under_review: () => t('common.status.inReview'),
  review: () => t('common.status.inReview'),
  submitted: () => t('common.status.inReview'),
  returned: () => t('common.status.returned'),
  approved: () => t('common.status.approved'),
  signed: () => t('common.status.signed'),
  locked: () => t('common.status.locked'),
  on_hold: () => t('common.status.onHold'),
  paused: () => t('common.status.onHold'),
  failed: () => t('common.status.failed'),
  complete: () => t('common.status.complete'),
  completed: () => t('common.status.complete'),
  done: () => t('common.status.complete'),
  active: () => t('common.status.active'),
  open: () => t('common.status.open'),
  closed: () => t('common.status.closed'),
  cancelled: () => t('common.status.cancelled'),
  canceled: () => t('common.status.cancelled'),
  archived: () => t('common.status.archived'),
  retired: () => t('common.status.retired'),
  published: () => t('common.status.published'),
  effective: () => t('common.status.effective'),
  superseded: () => t('common.status.superseded'),
  released: () => t('common.status.released'),
  quarantine: () => t('common.status.quarantine'),
  quarantined: () => t('common.status.quarantined'),
  available: () => t('common.status.available'),
  consumed: () => t('common.status.consumed'),
  expired: () => t('common.status.expired'),
  valid: () => t('common.status.valid'),
  invalid: () => t('common.status.invalid'),
  pending: () => t('common.status.pending'),
  rejected: () => t('common.status.rejected'),
} satisfies Record<string, () => string>

export function statusWord(
  status: string | null | undefined,
  kind?: string | null,
): string {
  if (!status) return '—'

  const own = workflowStatusEntry(status, kind)

  if (own) return own.label
  const key = statusKey(status)

  if (Object.hasOwn(WORDS, key))
    // SAFETY: the own-key check establishes membership in the literal map.
    return WORDS[key as keyof typeof WORDS]()
  const words = status.replace(/[_\s-]+/g, ' ').trim()

  return words ? words.charAt(0).toUpperCase() + words.slice(1) : '—'
}

export function statusTone(
  status: string | null | undefined,
  kind?: string | null,
): Tone {
  if (!status) return 'none'

  const own = workflowStatusEntry(status, kind)

  return own?.tone ?? ladderTone(status) ?? 'none'
}

export function moveWord(
  label: string | null | undefined,
  key: string,
  kind?: string | null,
): string {
  return label && label !== key ? label : statusWord(key, kind)
}
