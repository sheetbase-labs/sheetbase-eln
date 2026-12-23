import { rich, t } from '#/copy'
import { useMemo, useState } from 'react'

import { Notice } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Choice } from '#/components/ui/choice'
import { Field, Input } from '#/components/ui/input'
import { Muted } from '#/components/ui/layout'
import { RadioGroup } from '#/components/ui/radio-group'
import type { DataClient } from '#/lib/data-client'
import { formatCellValue } from '#/lib/format-numbers'
import { formatNotebookDateTime, notebookDataClient } from '#/lib/notebook-data'
import { useUserNames } from '#/lib/user-names'
import { cn } from '#/lib/utils'
import type { JsonValue } from '#/lib/workspace-admin'
import {
  CONFLICT_REASON_MAX,
  parseEnteredValue,
  resolveCellConflict,
} from './cell-conflict-data'
import type { CellConflictRow } from './cell-conflict-data'
import { SectionHeading } from '#/components/ui/section-heading'

export type { CellConflictRow, CellConflictState } from './cell-conflict-data'

type SelectedSide = 'remote' | 'local' | 'other'

export interface CellConflictPanelProps {
  conflict: CellConflictRow

  currentUserId?: string | null

  cellLabel?: string

  previousValue?: JsonValue

  unit?: string
  client?: DataClient

  onResolved?: (conflict: CellConflictRow) => void

  onAsk?: () => void

  askLabel?: string
  className?: string
}

export function CellConflictPanel({
  conflict: initialConflict,
  currentUserId,
  cellLabel,
  previousValue,
  unit,
  client = notebookDataClient,
  onResolved,
  onAsk,
  askLabel = t('notebook.cellConflictPanel.ask'),
  className,
}: CellConflictPanelProps) {
  const [conflict, setConflict] = useState(initialConflict)

  const authorIds = useMemo(() => {
    return [
      conflict.remote_author_user_id,
      conflict.local_author_user_id,
      conflict.resolved_by_user_id,
    ].filter((id): id is string => Boolean(id) && id !== currentUserId)
  }, [conflict, currentUserId])

  const { userLabel } = useUserNames(authorIds)

  const isResolved =
    conflict.state === 'resolved' &&
    conflict.resolved_by_user_id !== null &&
    conflict.resolved_at !== null &&
    conflict.reason !== null

  if (isResolved) {
    return (
      <ResolvedConflict
        conflict={conflict}
        currentUserId={currentUserId}
        cellLabel={cellLabel}
        unit={unit}
        userLabel={userLabel}
        className={className}
      />
    )
  }

  return (
    <OpenConflict
      conflict={conflict}
      currentUserId={currentUserId}
      cellLabel={cellLabel}
      previousValue={previousValue}
      unit={unit}
      client={client}
      onAsk={onAsk}
      askLabel={askLabel}
      className={className}
      userLabel={userLabel}
      onResolved={(next) => {
        setConflict(next)
        onResolved?.(next)
      }}
    />
  )
}

function OpenConflict({
  conflict,
  currentUserId,
  cellLabel,
  previousValue,
  unit,
  client = notebookDataClient,
  onResolved,
  onAsk,
  askLabel,
  className,
  userLabel,
}: CellConflictPanelProps & { userLabel: (id: string) => string }) {
  const [side, setSide] = useState<SelectedSide>('remote')
  const [entered, setEntered] = useState('')
  const [reason, setReason] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const trimmedReason = reason.trim()

  const reasonValid =
    trimmedReason.length > 0 && trimmedReason.length <= CONFLICT_REASON_MAX

  const valueReady = side !== 'other' || entered.trim() !== ''
  const canResolve = valueReady && reasonValid && !pending

  async function submit() {
    if (!canResolve) return

    const value =
      side === 'remote'
        ? conflict.remote_value
        : side === 'local'
          ? conflict.local_value
          : parseEnteredValue(entered)

    setPending(true)
    setError(null)

    try {
      const next = await resolveCellConflict(
        client,
        conflict.id,
        value,
        trimmedReason,
      )

      onResolved?.(next)
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t('notebook.cellConflictPanel.couldNotResolveThis'),
      )
    } finally {
      setPending(false)
    }
  }

  function actorLine(authorUserId: string | null, at: string | null): string {
    const who =
      authorUserId === null
        ? t('notebook.cellConflictPanel.anotherEditor')
        : authorUserId === currentUserId
          ? t('notebook.cellConflictPanel.you')
          : userLabel(authorUserId)

    return `${who} · ${formatNotebookDateTime(at)}`
  }

  return (
    <aside
      aria-label={t('notebook.cellConflictPanel.ariaLabel')}
      data-cell-conflict
      className={cn(
        'flex w-80 shrink-0 flex-col gap-3.5 border-l border-border bg-surface p-4',
        className,
      )}
    >
      <section>
        <SectionHeading as="h3" level="small" className="mb-1.5">
          {cellLabel
            ? t('notebook.cellConflictPanel.headingCell', { cell: cellLabel })
            : t('notebook.cellConflictPanel.heading')}
        </SectionHeading>
        <Muted>
          {previousValue !== undefined
            ? rich('notebook.cellConflictPanel.bothOfYouChanged2', {
                value: (
                  <span className="num text-fg">
                    {formatCellValue(previousValue, { exact: true })}
                  </span>
                ),
              })
            : t('notebook.cellConflictPanel.bothOfYouChanged')}
        </Muted>
      </section>

      <RadioGroup
        aria-label={t('notebook.cellConflictPanel.chooseValueAriaLabel')}
        value={side}
        onValueChange={(value) => {
          if (value === 'remote' || value === 'local' || value === 'other')
            setSide(value)
        }}
        className="flex flex-col gap-2"
      >
        <Choice
          value="remote"
          title={
            <span className="num font-semibold">
              {formatCellValue(conflict.remote_value, { exact: true })}
              {unit ? ` ${unit}` : ''}
            </span>
          }
        >
          {t('notebook.cellConflictPanel.actorlineOnline', {
            actorLine: actorLine(
              conflict.remote_author_user_id,
              conflict.remote_at,
            ),
          })}
        </Choice>
        <Choice
          value="local"
          title={
            <span className="num font-semibold">
              {formatCellValue(conflict.local_value, { exact: true })}
              {unit ? ` ${unit}` : ''}
            </span>
          }
        >
          {t('notebook.cellConflictPanel.actorlineOffline', {
            actorLine: actorLine(
              conflict.local_author_user_id,
              conflict.local_at,
            ),
          })}
        </Choice>
        <Choice value="other" title={t('notebook.cellConflictPanel.title')} />
      </RadioGroup>

      {side === 'other' ? (
        <Field
          label={t('notebook.cellConflictPanel.label')}
          error={
            valueReady
              ? undefined
              : t('notebook.cellConflictPanel.enterAValueTo')
          }
        >
          <Input
            value={entered}
            onChange={(event) => setEntered(event.target.value)}
            aria-label={t('notebook.cellConflictPanel.label')}
          />
        </Field>
      ) : null}

      <Field
        label={t('notebook.cellConflictPanel.reasonLabel')}
        required
        hint={t('common.states.required')}
      >
        <Input
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          aria-label={t('notebook.cellConflictPanel.reasonLabel')}
          maxLength={CONFLICT_REASON_MAX}
        />
      </Field>

      {error ? (
        <Notice tone="bad" icon="warn">
          {error}
        </Notice>
      ) : null}

      <div className="flex gap-1.5">
        <Button
          type="button"
          variant="primary"
          size="sm"
          onClick={() => void submit()}
          disabled={!canResolve}
        >
          {pending
            ? t('notebook.cellConflictPanel.resolving')
            : t('notebook.cellConflictPanel.resolve')}
        </Button>
        {onAsk ? (
          <Button type="button" size="sm" onClick={onAsk}>
            {askLabel}
          </Button>
        ) : null}
      </div>

      <Muted>{t('notebook.cellConflictPanel.bothValuesAndYour')}</Muted>
    </aside>
  )
}

function ResolvedConflict({
  conflict,
  currentUserId,
  cellLabel,
  unit,
  userLabel,
  className,
}: {
  conflict: CellConflictRow
  currentUserId?: string | null
  cellLabel?: string
  unit?: string
  userLabel: (userId: string) => string
  className?: string
}) {
  const resolverId = conflict.resolved_by_user_id

  const resolver =
    resolverId === null
      ? t('notebook.cellConflictPanel.unknown')
      : resolverId === currentUserId
        ? t('notebook.cellConflictPanel.you')
        : userLabel(resolverId)

  return (
    <aside
      aria-label={t('notebook.cellConflictPanel.resolvedConflictAriaLabel')}
      data-cell-conflict-resolved
      className={cn(
        'flex w-80 shrink-0 flex-col gap-3.5 border-l border-border bg-surface p-4',
        className,
      )}
    >
      <section>
        <SectionHeading as="h3" level="small" className="mb-1.5">
          {cellLabel
            ? t('notebook.cellConflictPanel.headingCell', { cell: cellLabel })
            : t('notebook.cellConflictPanel.heading')}
        </SectionHeading>
        <Notice tone="info" icon="check">
          {t('notebook.cellConflictPanel.resolved')}
        </Notice>
      </section>

      <div>
        <span className="num block font-semibold text-fg">
          {formatCellValue(conflict.resolved_value, { exact: true })}
          {unit ? ` ${unit}` : ''}
        </span>
        <Muted>
          {resolver} · {formatNotebookDateTime(conflict.resolved_at)}
        </Muted>
        {conflict.reason ? <Muted>“{conflict.reason}”</Muted> : null}
      </div>

      <Muted>{t('notebook.cellConflictPanel.bothValuesAndThis')}</Muted>
    </aside>
  )
}
