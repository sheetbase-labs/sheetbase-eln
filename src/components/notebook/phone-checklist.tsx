import * as React from 'react'
import { Link } from '@tanstack/react-router'
import type { LinkProps } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'

import { t } from '#/copy'
import { Icon } from '#/components/icons'
import type { IconName } from '#/components/icons'
import { Button } from '#/components/ui/button'
import { Card } from '#/components/ui/card'
import { SectionHeading } from '#/components/ui/section-heading'
import { Skeleton } from '#/components/ui/skeleton'
import { currentPart } from '#/lib/experiment-parts'
import type { PartProgress } from '#/lib/experiment-parts'
import { formatMetricValue } from '#/lib/format-numbers'
import { formatDate, notebookDataClient } from '#/lib/notebook-data'
import type { NotebookBlock } from '#/lib/notebook-data'
import { NOTEBOOK_TEXT_SEARCH, notebookSections } from '#/lib/notebook-sections'
import { currentStep, stepNumberOf } from '#/lib/step-status'
import type { StepProgress } from '#/lib/step-status'
import { cn } from '#/lib/utils'
import { PartStep } from './current-step-card'
import { StepWaitNote } from './gates'
import {
  ChecklistActionsSlot,
  usePhoneChecklist,
} from './phone-checklist-place'
import {
  BookStepInstrument,
  StepPlateDialog,
  StepResultFields,
  useSetStepDone,
  useStepResultForm,
} from './step-actions'
import { StepMark } from './step-mark'
import { platesLine } from './step-plates-line'
import { StepTimerControl } from './step-timer'
import { useRecordSteps } from './use-record-steps'

interface StepResult {
  id: string
  label: string
  value: string
  unit: string
}

const resultText = z.string().catch('')

function resultsOf(
  blocks: readonly NotebookBlock[],
  stepId: string,
): StepResult[] {
  return blocks.flatMap(({ id, type, payload }) =>
    type === 'metric' && payload.stepBlockId === stepId
      ? [
          {
            id,
            label: resultText.parse(payload.label),
            value: formatMetricValue(payload.value),
            unit: resultText.parse(payload.unit),
          },
        ]
      : [],
  )
}

/** The notebook's text, at one block or from the top. */
function textLink(blockId?: string): LinkProps {
  return {
    to: '.',
    // SAFETY: the notebook route declares no search schema
    search: NOTEBOOK_TEXT_SEARCH as never,
    hash: blockId ? `block-${blockId}` : '',
  }
}

/**
 * An experiment on a phone: its steps to tick and record against, then its
 * sections and its other pages, each a tap away.
 */
export function PhoneChecklist({
  recordId,
  allBlocks,
  blocks,
  part,
  isLoading,
  canEdit,
  startedAt,
  workspaceId,
  currentUserId,
  currentUserName,
}: {
  recordId: string

  /** Every block of the experiment, so progress counts all its parts. */
  allBlocks: readonly NotebookBlock[]

  /** The blocks of the part on screen, or all of them. */
  blocks: readonly NotebookBlock[]
  part: PartProgress | null
  isLoading: boolean
  canEdit: boolean
  startedAt: string
  workspaceId?: string
  currentUserId: string
  currentUserName: string
}) {
  const { steps, parts } = useRecordSteps(recordId, allBlocks)
  const pages = usePhoneChecklist()?.pages ?? []

  if (isLoading) return <ChecklistSkeleton />

  const shown = new Set(blocks.map((block) => block.id))
  const shownSteps = steps.filter((step) => shown.has(step.blockId))
  const nowPart = currentPart(parts)

  return (
    <div className="-mx-4 pb-4" data-testid="phone-checklist">
      <ChecklistActionsSlot first />
      {shownSteps.length > 0 ? (
        <StepList
          recordId={recordId}
          steps={shownSteps}
          blocks={blocks}
          canEdit={canEdit}
        />
      ) : null}
      {nowPart && nowPart.id === part?.id && !currentStep(steps) ? (
        <Card className="mx-4 mt-4 flex flex-col gap-3" padding="lg">
          <PartStep
            recordId={recordId}
            part={nowPart}
            parts={parts}
            canEdit={canEdit}
            startedAt={startedAt}
            workspaceId={workspaceId}
            currentUserId={currentUserId}
            currentUserName={currentUserName}
          />
        </Card>
      ) : null}
      {shownSteps.length > 0 ? <ChecklistActionsSlot /> : null}
      <SectionList blocks={blocks} />
      {shownSteps.length > 0 ? null : <ChecklistActionsSlot />}
      {pages.length > 0 ? (
        <nav aria-label={t('notebook.stepList.more')}>
          <SectionHeading level="group" className="px-4 pb-1 pt-6">
            {t('notebook.stepList.more')}
          </SectionHeading>
          <ul className="m-0 list-none divide-y divide-border-subtle p-0">
            {pages.map((page) => (
              <li key={page.link?.to}>
                <ListLink link={page.link ?? {}} title={page.label}>
                  {page.count === 0 ? null : page.count}
                </ListLink>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
    </div>
  )
}

function ChecklistSkeleton() {
  return (
    <div className="flex flex-col gap-3 pt-2" aria-busy="true">
      {['a', 'b', 'c', 'd', 'e'].map((key) => (
        <Skeleton key={key} className="h-10" />
      ))}
    </div>
  )
}

function StepList({
  recordId,
  steps,
  blocks,
  canEdit,
}: {
  recordId: string
  steps: readonly StepProgress[]
  blocks: readonly NotebookBlock[]
  canEdit: boolean
}) {
  // Until a person picks a step, the one to do next is open. Ticking it moves
  // on to the next.
  const [picked, setPicked] = React.useState<{ id: string | null } | null>(null)
  const next = canEdit ? (currentStep(steps)?.blockId ?? null) : null
  const open = picked ? picked.id : next
  const setDone = useSetStepDone(recordId)

  return (
    <ol
      aria-label={t('notebook.stepList.label')}
      className="m-0 list-none divide-y divide-border-subtle border-0 border-b border-solid border-border-subtle p-0"
    >
      {steps.map((step) => (
        <StepRow
          key={step.blockId}
          recordId={recordId}
          step={step}
          results={resultsOf(blocks, step.blockId)}
          canEdit={canEdit}
          open={open === step.blockId}
          onOpenChange={(opening) =>
            setPicked({ id: opening ? step.blockId : null })
          }
          onTick={() => {
            const done = step.status !== 'done'

            setDone.mutate({
              blockId: step.blockId,
              number: stepNumberOf(step),
              done,
            })

            if (done) setPicked(null)
          }}
        />
      ))}
    </ol>
  )
}

function StepTick({
  step,
  canEdit,
  onTick,
}: {
  step: StepProgress
  canEdit: boolean
  onTick: () => void
}) {
  const number = stepNumberOf(step)
  const done = step.status === 'done'

  if (!canEdit)
    return (
      <span className="flex w-13 shrink-0 items-center pl-4">
        <StepMark
          number={number}
          done={done}
          label={
            done
              ? t('notebook.stepList.isDone', { number })
              : t('notebook.stepList.notDone', { number })
          }
        />
      </span>
    )

  return (
    <button
      type="button"
      aria-pressed={done}
      aria-label={
        done
          ? t('notebook.stepList.reopen', { number })
          : t('notebook.stepList.markDone', { number })
      }
      onClick={onTick}
      className="flex w-13 shrink-0 cursor-pointer items-center border-0 bg-transparent p-0 pl-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
    >
      <StepMark number={number} done={done} current={step.current} />
    </button>
  )
}

function StepRow({
  recordId,
  step,
  results,
  canEdit,
  open,
  onOpenChange,
  onTick,
}: {
  recordId: string
  step: StepProgress
  results: readonly StepResult[]
  canEdit: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  onTick: () => void
}) {
  const panelId = React.useId()
  const done = step.status === 'done'
  const last = results.at(-1)

  return (
    <li className={cn('min-w-0', open && 'bg-surface-muted')}>
      <div className="flex min-h-13 items-stretch">
        <StepTick step={step} canEdit={canEdit} onTick={onTick} />
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          onClick={() => onOpenChange(!open)}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 border-0 bg-transparent py-2 pl-0 pr-4 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
        >
          <span
            className={cn(
              'min-w-0 flex-1 text-prose',
              open ? 'font-semibold' : 'line-clamp-2',
              done && !open ? 'text-fg-muted' : 'text-fg',
            )}
          >
            {step.text}
          </span>
          {last && !open ? (
            <span className="max-w-[45%] shrink-0 truncate text-body text-fg tabular-nums">
              {last.value} <span className="text-fg-muted">{last.unit}</span>
            </span>
          ) : null}
          <Icon
            name={open ? 'chevronUp' : 'chevronDown'}
            size={16}
            className="text-fg-faint"
          />
        </button>
      </div>
      {open ? (
        <div id={panelId} className="flex flex-col gap-3 pb-4 pl-13 pr-4">
          <StepDetail step={step} results={results} canEdit={canEdit} />
          {canEdit ? <StepTools recordId={recordId} step={step} /> : null}
        </div>
      ) : null}
    </li>
  )
}

function StepDetail({
  step,
  results,
  canEdit,
}: {
  step: StepProgress
  results: readonly StepResult[]
  canEdit: boolean
}) {
  const done = step.status === 'done'

  const facts = [
    done && step.completedAt
      ? t('notebook.stepList.doneOn', { date: formatDate(step.completedAt) })
      : null,
    step.plates > 0 ? platesLine(step) : null,
    step.note,
  ].filter(Boolean)

  return (
    <>
      {facts.length > 0 ? (
        <p className="m-0 -mt-1.5 whitespace-pre-line text-body text-fg-muted">
          {facts.join(' · ')}
        </p>
      ) : null}
      {done ? null : <StepWaitNote blockId={step.blockId} />}
      {step.durationSeconds !== null && !done && canEdit ? (
        <StepTimerControl
          blockId={step.blockId}
          durationSeconds={step.durationSeconds}
        />
      ) : null}
      {results.length > 0 ? (
        <ul className="m-0 flex list-none flex-col divide-y divide-border-subtle p-0">
          {results.map((result) => (
            <li
              key={result.id}
              className="flex items-baseline gap-3 py-2 text-prose"
            >
              <span className="min-w-0 flex-1 text-fg-muted">
                {result.label}
              </span>
              <span className="min-w-0 font-medium text-fg tabular-nums">
                {result.value}{' '}
                <span className="font-normal text-fg-muted">{result.unit}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  )
}

function StepTools({
  recordId,
  step,
}: {
  recordId: string
  step: StepProgress
}) {
  const [adding, setAdding] = React.useState<'result' | 'plate' | null>(null)
  const close = () => setAdding(null)

  if (adding === 'result')
    return <StepResultEntry recordId={recordId} step={step} onClose={close} />

  const openLabel = t('notebook.stepList.openInNotebook', {
    number: stepNumberOf(step),
  })

  return (
    <>
      <div className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2">
        <Button icon="plus" onClick={() => setAdding('result')}>
          {t('notebook.stepList.result')}
        </Button>
        <Button icon="grid" onClick={() => setAdding('plate')}>
          {t('notebook.stepList.plate')}
        </Button>
        <BookStepInstrument recordId={recordId} step={step} short />
        <Button
          size="icon"
          icon="edit"
          aria-label={openLabel}
          nativeButton={false}
          render={<Link {...textLink(step.blockId)} />}
        />
      </div>
      {adding === 'plate' ? (
        <StepPlateDialog recordId={recordId} step={step} onClose={close} />
      ) : null}
    </>
  )
}

function StepResultEntry({
  recordId,
  step,
  onClose,
}: {
  recordId: string
  step: StepProgress
  onClose: () => void
}) {
  const form = useStepResultForm(recordId, step, onClose)

  return (
    <form className="flex flex-col gap-3" onSubmit={form.onSubmit}>
      <StepResultFields form={form} />
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={!form.canSave}>
          {form.saving ? t('common.states.saving') : t('common.actions.save')}
        </Button>
        <Button onClick={onClose}>{t('common.actions.cancel')}</Button>
      </div>
    </form>
  )
}

function useSheetNames(ids: readonly string[]) {
  return useQuery({
    queryKey: ['sheet-instances', 'names', ...ids],
    queryFn: async () => {
      const rows = await notebookDataClient.list<{ id: string; name: string }>(
        'sheet_instances',
        `?id=in.(${ids.join(',')})&select=id,name`,
      )

      return new Map(rows.map((row) => [row.id, row.name]))
    },
    enabled: ids.length > 0,
  })
}

function SectionList({ blocks }: { blocks: readonly NotebookBlock[] }) {
  const sections = React.useMemo(() => notebookSections(blocks), [blocks])

  const names = useSheetNames(
    sections.flatMap((section) => (section.sheetId ? [section.sheetId] : [])),
  ).data

  return (
    <section>
      <SectionHeading
        level="group"
        className="px-4 pb-1 pt-5"
        action={
          <Button
            variant="quiet"
            nativeButton={false}
            render={<Link {...textLink()} />}
          >
            {t('notebook.stepList.openNotebook')}
          </Button>
        }
      >
        {t('notebook.stepList.sections')}
      </SectionHeading>
      <ul className="m-0 list-none divide-y divide-border-subtle p-0">
        {sections.map((section) => (
          <li key={section.blockId}>
            <ListLink
              link={textLink(section.blockId)}
              icon={section.icon}
              title={section.title}
            >
              {(section.sheetId ? names?.get(section.sheetId) : undefined) ??
                section.line}
            </ListLink>
          </li>
        ))}
      </ul>
    </section>
  )
}

function ListLink({
  link,
  icon,
  title,
  children,
}: {
  link: LinkProps
  icon?: IconName
  title: React.ReactNode
  children?: React.ReactNode
}) {
  return (
    <Link
      {...link}
      className="flex h-12 items-center gap-3 px-4 text-prose text-fg no-underline hover:bg-row-hover hover:text-fg hover:no-underline active:bg-nav-selected focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
    >
      {icon ? <Icon name={icon} size={16} className="text-fg-muted" /> : null}
      <span className="max-w-[70%] shrink-0 truncate">{title}</span>
      <span className="min-w-0 flex-1 truncate text-body text-fg-muted">
        {children}
      </span>
      <Icon name="chevronRight" size={16} className="text-fg-faint" />
    </Link>
  )
}

/** Above the notebook's text on a phone: the way back to the steps. */
export function BackToChecklist() {
  const checklist = usePhoneChecklist()

  if (!checklist?.behindText) return null

  return (
    <div className="sticky top-0 z-20 -mx-4 flex items-center justify-between gap-3 border-0 border-b border-solid border-border-subtle bg-surface px-1.5 pr-4">
      <Button
        variant="quiet"
        icon="chevronLeft"
        nativeButton={false}
        // SAFETY: the notebook route declares no search schema
        render={<Link to="." search={{} as never} hash="" />}
      >
        {checklist.total > 0
          ? t('notebook.stepList.back')
          : t('notebook.stepList.backToSections')}
      </Button>
      {checklist.total > 0 ? (
        <span className="text-body text-fg-muted tabular-nums">
          {t('notebook.stepList.doneOf', {
            done: String(checklist.done),
            total: String(checklist.total),
          })}
        </span>
      ) : null}
    </div>
  )
}
