import { Link } from '@tanstack/react-router'
import { z } from 'zod'

import { t } from '#/copy'
import { Icon } from '#/components/icons'
import { BoardButton, BoardStatus } from '#/features/pipelines/board/board'
import { buttonVariants } from '#/components/ui/button'
import { Card } from '#/components/ui/card'
import { DescriptionList } from '#/components/ui/layout'
import { SectionHeading } from '#/components/ui/section-heading'
import { toast } from '#/components/ui/sonner'
import {
  runStatus,
  useRunPrompts,
  useWorkspaceMemberNames,
} from '#/components/pipelines/pipelines-data'
import { useReproduceRun } from '#/components/pipelines/run-reproduction'
import { formatNotebookDateTime } from '#/lib/notebook-data'
import type {
  PipelineRunPromptWire,
  PipelineRunWire,
} from '#/lib/pipelines/types'

import './starts-board.css'
import { useRemindRun, useRunManifest } from './starts-data'
import type { RunManifestInfo } from './starts-data'

function becauseOf(run: PipelineRunWire, heard: string | null): string {
  if (run.retry_of_run_id) return t('features.pipelineStarts.selected.byRetry')

  if (run.trigger_kind === 'event')
    return heard ?? t('features.pipelineStarts.selected.byEvent')

  if (run.trigger_kind === 'scheduled')
    return t('features.pipelineStarts.selected.byScheduled')

  return t('features.pipelineStarts.selected.byManual')
}

const formTitle = z.object({ title: z.string() })

function Facts({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <DescriptionList
      items={items}
      labelWidth={82}
      className="num gap-x-2 gap-y-[5px] [&_dd]:font-normal"
    />
  )
}

function RunFacts({
  run,
  version,
  heard,
  prompt,
}: {
  run: PipelineRunWire
  version: string
  heard: string | null
  prompt: PipelineRunPromptWire | undefined
}) {
  const waiting = run.status === 'waiting'
  const title = prompt ? formTitle.safeParse(prompt.form_schema) : null

  const items: [string, React.ReactNode][] = [
    [
      t('features.pipelineStarts.selected.started'),
      <span key="started" className="num">
        {formatNotebookDateTime(run.started_at, { zone: true })} · {version}
      </span>,
    ],
    [t('features.pipelineStarts.selected.because'), becauseOf(run, heard)],
  ]

  if (waiting)
    items.push(
      [
        t('features.pipelineStarts.selected.waitingAt'),
        title?.success
          ? title.data.title
          : t('features.pipelineStarts.selected.stepUnknown'),
      ],
      [
        t('features.pipelineStarts.selected.expires'),
        prompt?.expires_at ? (
          <span key="expires" className="num">
            {formatNotebookDateTime(prompt.expires_at, { zone: true })},{' '}
            {t('features.pipelineStarts.selected.afterwards')}
          </span>
        ) : (
          t('features.pipelineStarts.selected.noExpiry')
        ),
      ],
    )

  return <Facts items={items} />
}

function ManifestPanel({
  manifest,
  version,
  pinned,
}: {
  manifest: RunManifestInfo | null | undefined
  version: string
  pinned: number
}) {
  return (
    <div>
      <SectionHeading
        as="h3"
        level="group"
        className="mb-2 flex h-6 items-center gap-1.5"
      >
        {manifest ? (
          <>
            <Icon name="check" size={12} />
            {manifest.signed
              ? t('features.pipelineStarts.selected.manifestSigned')
              : t('features.pipelineStarts.selected.manifestKept')}
          </>
        ) : (
          t('features.pipelineStarts.selected.manifestNone')
        )}
      </SectionHeading>
      {manifest ? (
        <Facts
          items={[
            [
              t('features.pipelineStarts.selected.inputs'),
              t('features.pipelineStarts.selected.inputsPinned', {
                count: pinned,
              }),
            ],
            [
              t('features.pipelineStarts.selected.version'),
              <span key="version">
                {version} ·{' '}
                <span className="mono text-caption">
                  {manifest.digest.slice(0, 4)}…{manifest.digest.slice(-3)}
                </span>
              </span>,
            ],
            [
              t('features.pipelineStarts.selected.chain'),
              t('features.pipelineStarts.selected.chained', {
                number: manifest.sequence,
              }),
            ],
          ]}
        />
      ) : (
        <span className="muted" style={{ fontSize: 12 }}>
          {t('features.pipelineStarts.selected.manifestNoneHint')}
        </span>
      )}
    </div>
  )
}

function RemindButton({
  runId,
  workspaceId,
  asked,
}: {
  runId: string
  workspaceId: string
  asked: string[]
}) {
  const remind = useRemindRun(workspaceId)

  return (
    <BoardButton
      size="sm"
      icon="bell"
      disabled={remind.isPending}
      onClick={() =>
        remind.mutate(runId, {
          onSuccess: (count) =>
            toast(
              count > 0
                ? t('features.pipelineStarts.selected.reminded', { count })
                : t('features.pipelineStarts.selected.nobodyToRemind'),
            ),
          onError: () =>
            toast(t('features.pipelineStarts.selected.remindFailed')),
        })
      }
    >
      {asked.length === 1
        ? t('features.pipelineStarts.selected.remind', { person: asked[0] })
        : t('features.pipelineStarts.selected.remindThem')}
    </BoardButton>
  )
}

function ReproduceButton({ runId }: { runId: string }) {
  const reproduce = useReproduceRun(runId)

  return (
    <>
      <BoardButton
        size="sm"
        icon="play"
        disabled={reproduce.isPending}
        onClick={() => reproduce.mutate()}
      >
        {t('features.pipelineStarts.selected.reproduce')}
      </BoardButton>
      <div className="muted" style={{ fontSize: 11, lineHeight: '16px' }}>
        {t('features.pipelineStarts.selected.reproduceHint')}
      </div>
    </>
  )
}

export function SelectedRun({
  run,
  number,
  version,
  heard,
  pipelineId,
  workspaceId,
}: {
  run: PipelineRunWire
  number: number | undefined

  version: string

  heard: string | null
  pipelineId: string
  workspaceId: string
}) {
  const status = runStatus(run.status)
  const prompts = useRunPrompts(run.id)
  const members = useWorkspaceMemberNames()
  const manifest = useRunManifest(run.id)
  const waiting = run.status === 'waiting'
  const prompt = (prompts.data ?? []).find((p) => p.answered_at === null)

  const asked = prompt
    ? prompt.asked_user_ids.map((id) => members.data?.[id] ?? id)
    : []

  const heading = t('features.pipelineStarts.selected.title', {
    number: number ?? 0,
  })

  return (
    <Card render={<section />} aria-label={heading}>
      <div className="rp-grid">
        <div>
          <div className="rp-head">
            <SectionHeading level="group">{heading}</SectionHeading>
            <BoardStatus tone={status.tone}>
              {waiting && asked.length > 0
                ? t('features.pipelineStarts.selected.waitingFor', {
                    people: asked.join(', '),
                  })
                : status.label}
            </BoardStatus>
          </div>
          <RunFacts run={run} version={version} heard={heard} prompt={prompt} />
        </div>

        <ManifestPanel
          manifest={manifest.data}
          version={version}
          pinned={Object.keys(run.input_versions).length}
        />

        <div className="rp-actions">
          <Link
            to="/pipelines/$pipelineId/runs/$runId"
            params={{ pipelineId, runId: run.id }}
            className={buttonVariants({ size: 'sm' })}
          >
            {t('features.pipelineStarts.selected.open')}
          </Link>
          {waiting ? (
            <RemindButton
              runId={run.id}
              workspaceId={workspaceId}
              asked={asked}
            />
          ) : null}
          {manifest.data ? <ReproduceButton runId={run.id} /> : null}
        </div>
      </div>
    </Card>
  )
}
