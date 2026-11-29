/**
 * The reading room's one bar: where this review is, whether the checks passed,
 * whether to read the whole record or only what changed, and the decision.
 * Everything a reviewer decides with sits here and nowhere else on the page.
 */
import type { ReactNode } from 'react'
import { Link } from '@tanstack/react-router'

import { PresenceStack } from '#/components/collaboration/presence-avatars'
import { Icon } from '#/components/icons'
import { Button } from '#/components/ui/button'
import { Tabs } from '#/components/ui/tabs'
import { t } from '#/copy'
import { cn } from '#/lib/utils'

export type ReviewChecksState = 'passed' | 'running' | 'failed' | 'unknown'

export function ReviewBar({
  title,
  identifier,
  authorName,
  roundLabel,
  checks,
  onShowFinding,
  marks,
  onMarksChange,
  canCompare,
  draftCount,
  actions,
}: {
  title: string
  identifier: string | null
  authorName: string | null
  roundLabel: string | null
  checks: { state: ReviewChecksState; count: number; authorName: string }
  /** Jump to the first failed check, when there is one. */
  onShowFinding?: () => void
  marks: boolean
  onMarksChange: (marks: boolean) => void
  /** Whether there is an earlier version to mark against. */
  canCompare: boolean
  draftCount: number
  /** The decision: Request changes, Approve and sign and the menu. */
  actions: ReactNode
}) {
  return (
    <div
      role="region"
      aria-label={t('projects.revisionPage.reviewLabel')}
      className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-surface px-4 py-2.5 md:px-6"
    >
      <Button
        variant="quiet"
        size="sm"
        nativeButton={false}
        render={<Link to="/inbox" role="link" />}
      >
        <Icon name="arrowLeft" size={14} aria-hidden />
        {t('projects.reviewRoom.back')}
      </Button>
      <span aria-hidden="true" className="h-5 w-px bg-border" />
      <div className="min-w-0 flex-1 basis-60">
        <h1 className="m-0 truncate text-body font-semibold text-fg">
          {title}
        </h1>
        <p className="m-0 flex min-w-0 flex-wrap items-center gap-x-3 text-label text-fg-muted">
          {identifier ? <span className="mono">{identifier}</span> : null}
          {authorName ? <span>{authorName}</span> : null}
          {roundLabel ? <span>{roundLabel}</span> : null}
        </p>
      </div>

      {/* COLLAB-04: who else is reviewing right now. */}
      <PresenceStack className="justify-end" />

      <ChecksLine checks={checks} onShowFinding={onShowFinding} />

      {canCompare ? (
        <Tabs
          mode="state"
          variant="segment"
          label={t('projects.reviewRoom.view')}
          value={marks ? 'changes' : 'whole'}
          onValueChange={(value) => onMarksChange(value === 'changes')}
          items={[
            { key: 'whole', label: t('projects.reviewRoom.wholeRecord') },
            { key: 'changes', label: t('projects.reviewRoom.changes') },
          ]}
        />
      ) : null}

      {draftCount > 0 ? (
        <span className="text-label text-fg-muted" role="status">
          {t('projects.reviewRoom.drafts', { count: draftCount })}
        </span>
      ) : null}

      <div className="flex items-center gap-2">{actions}</div>
    </div>
  )
}

/** Says nothing is wrong, or what needs the author; a failure scrolls to it. */
function ChecksLine({
  checks,
  onShowFinding,
}: {
  checks: { state: ReviewChecksState; count: number; authorName: string }
  onShowFinding?: () => void
}) {
  if (checks.state === 'unknown') return null

  if (checks.state === 'failed') {
    return (
      <button
        type="button"
        onClick={onShowFinding}
        className={cn(
          'inline-flex h-7 items-center gap-1.5 rounded-md bg-warning-wash px-2 text-label font-medium text-warning-text outline-none',
          'focus-visible:ring-2 focus-visible:ring-ring',
        )}
      >
        <Icon name="warn" size={12} aria-hidden />
        {t('projects.reviewRoom.checksNeedAuthor', {
          count: checks.count,
          name: checks.authorName,
        })}
      </button>
    )
  }

  return (
    <span
      role="status"
      className={cn(
        'inline-flex h-6 items-center gap-1.5 rounded-full px-2 text-label',
        checks.state === 'passed'
          ? 'bg-success-wash text-success-text'
          : 'text-fg-muted',
      )}
    >
      <Icon
        name="check"
        size={12}
        aria-hidden
      />
      {checks.state === 'passed'
        ? t('projects.reviewRoom.checksPassed')
        : t('projects.reviewRoom.checksRunning')}
    </span>
  )
}
