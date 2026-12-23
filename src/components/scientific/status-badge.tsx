import { Status } from '#/components/ui/status'
import type { Tone } from '#/components/ui/status'
import type { IconName } from '#/components/icons'
import { cn } from '#/lib/utils'
import { useWorkflowWordsVersion } from '#/lib/use-workflow-words'
import { workflowStatusEntry } from '#/lib/workflow-words'

import { statusLabel, statusVocabularies } from './status-vocabularies'
import type {
  StatusDomain,
  StatusTone,
  StatusVocabulary,
} from './status-vocabularies'

export type {
  StatusDefinition,
  StatusDomain,
  StatusTone,
  StatusVocabulary,
} from './status-vocabularies'

const ringForIcon: Partial<Record<IconName, Tone>> = {
  clock: 'draft',
  calendar: 'draft',
  play: 'progress',
  search: 'review',
  check: 'ok',
  x: 'bad',
  warn: 'warn',
  arrowLeft: 'warn',
  pause: 'warn',
  archive: 'stored',
  lock: 'stored',
}

const ringForTone: Record<StatusTone, Tone> = {
  neutral: 'draft',
  info: 'progress',
  success: 'ok',
  warning: 'warn',
  danger: 'bad',
  violet: 'review',
}

export interface StatusBadgeProps {
  status: string

  domain?: StatusDomain

  vocabulary?: StatusVocabulary

  kind?: string
  size?: 'sm' | 'md'
  className?: string
}

export function StatusBadge({
  status,
  domain,
  vocabulary,
  kind,
  size = 'sm',
  className,
}: StatusBadgeProps) {
  useWorkflowWordsVersion()
  const own = kind ? workflowStatusEntry(status, kind) : null

  const vocab: StatusVocabulary | undefined =
    vocabulary ?? (domain ? statusVocabularies[domain] : undefined)

  const normalised = status.replace(/_/g, '-')
  const def = vocab?.[status] ?? vocab?.[normalised]

  const label = own ? own.label : vocab ? statusLabel(vocab, status) : status

  const tone = own
    ? own.tone
    : def
      ? (ringForIcon[def.icon] ?? ringForTone[def.tone])
      : 'none'

  return (
    <Status
      tone={tone}
      data-status={status}
      className={cn(size === 'sm' ? 'text-caption' : 'text-body', className)}
    >
      {label}
    </Status>
  )
}
