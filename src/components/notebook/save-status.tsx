import { t } from '#/copy'
import * as React from 'react'
import { Icon } from '#/components/icons'
import { Spinner } from '#/components/ui/spinner'

import { cn } from '#/lib/utils'
import type { AutosaveStatus } from './use-autosave'

const META: Record<
  AutosaveStatus,
  {
    label: string
    icon: React.ReactNode
    className: string

    testId: string
  }
> = {
  clean: {
    label: t('common.states.saved'),
    icon: <Icon name="check" size={12} aria-hidden="true" />,
    className: 'text-success-text',
    testId: 'clean',
  },
  dirty: {
    label: t('notebook.saveStatus.label'),
    icon: <Icon name="edit" size={12} aria-hidden="true" />,
    className: 'text-fg-muted',
    testId: 'dirty',
  },
  saving: {
    label: t('common.states.saving'),
    icon: <Spinner size={12} />,
    className: 'text-fg-muted',
    testId: 'saving',
  },
  retrying: {
    label: t('common.states.retrying'),
    icon: <Spinner size={12} />,
    className: 'text-warning-text',
    testId: 'retrying',
  },
  offline: {
    label: t('notebook.saveStatus.offlineWillSaveWhenLabel'),
    icon: <Icon name="warn" size={12} aria-hidden="true" />,
    className: 'text-warning-text',
    testId: 'offline',
  },
  failed: {
    label: t('notebook.saveStatus.saveFailedLabel'),
    icon: <Icon name="warn" size={12} aria-hidden="true" />,
    className: 'text-danger-text',
    testId: 'failed',
  },
  conflict: {
    label: t('notebook.saveStatus.conflictNeedsReviewLabel'),
    icon: <Icon name="warn" size={12} aria-hidden="true" />,
    className: 'text-danger-text',
    testId: 'conflict',
  },
}

export interface SaveStatusProps {
  status: AutosaveStatus

  message?: string | null
  className?: string
}

export function SaveStatus({ status, message, className }: SaveStatusProps) {
  const meta = META[status]

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 text-caption',
        meta.className,
        className,
      )}
      data-save-status={meta.testId}
      role="status"
      aria-live="polite"
    >
      {meta.icon}
      <span>{message ?? meta.label}</span>
    </span>
  )
}
