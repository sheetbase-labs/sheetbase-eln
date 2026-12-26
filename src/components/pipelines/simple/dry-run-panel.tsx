import { useState } from 'react'
import { z } from 'zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import { cn } from '#/lib/utils'
import { Avatar } from '#/components/ui/avatar'
import { Button } from '#/components/ui/button'
import { Notice } from '#/components/ui/alert'
import { Muted } from '#/components/ui/layout'
import { Icon } from '#/components/icons'
import type { IconName } from '#/components/icons'
import { t } from '#/copy'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
import { words } from '#/lib/pipelines/simple/words'
import { formatTime } from '#/lib/format-date'
import { tryPipelineDraft } from '#/lib/pipelines/data'
import { explainRunError } from '#/lib/pipelines/run-errors'
import {
  allRowsConfig,
  matchOnlyConfig,
  stripConfig,
} from '#/lib/pipelines/simple/compile'
import {
  EVENT_PERSON,
  RECIPE_SOURCE_INPUT,
} from '#/lib/pipelines/simple/recipe'
import type {
  PipelineRecipe,
  RecipeAction,
} from '#/lib/pipelines/simple/recipe'
import { PreviewValue } from '#/components/pipelines/preview-value'
import { usePreviewRecords } from '#/lib/pipelines/preview-records'
import type { ResultPreview } from '#/lib/pipelines/result-preview'
import { useLatestSnapshot } from './use-simple-data'
import type { LatestSnapshot } from './use-simple-data'
import { SectionHeading } from '#/components/ui/section-heading'

const d = words('dry')

function itemKeys<T>(items: readonly T[]): string[] {
  const seen = new Map<string, number>()

  return items.map((item) => {
    const base = JSON.stringify(item)
    const occurrence = seen.get(base) ?? 0

    seen.set(base, occurrence + 1)

    return `${base}#${occurrence}`
  })
}

async function runDryRun({
  workspaceId,
  recipe,
  recipeKey,
  snapshot,
}: {
  workspaceId: string
  recipe: PipelineRecipe
  recipeKey: string
  snapshot: LatestSnapshot
}): Promise<DryRunResult> {
  const inputVersions = { [RECIPE_SOURCE_INPUT]: snapshot.id }
  const matchConfig = matchOnlyConfig(recipe)

  const parameters = Object.fromEntries(
    matchConfig.parameters.flatMap((parameter) =>
      parameter.default === undefined
        ? []
        : [[parameter.name, parameter.default]],
    ),
  )

  const strip = stripConfig(recipe)

  const [matched, all, points] = await Promise.all([
    tryPipelineDraft({
      workspaceId,
      configuration: matchConfig,
      inputVersions,
      parameters,
    }),
    tryPipelineDraft({
      workspaceId,
      configuration: allRowsConfig(),
      inputVersions,
      parameters: {},
    }),
    strip
      ? tryPipelineDraft({
          workspaceId,
          configuration: strip,
          inputVersions,
          parameters,
        })
      : Promise.resolve(null),
  ])

  if (!matched.ok)
    return {
      recipeKey,
      snapshotLabel: snapshot.label,
      matched: { columns: [], rows: [], rowCount: 0, truncated: false },
      total: 0,
      failure: matched.errorMessage || explainRunError(matched.errorCode).title,
      strip: [],
    }

  return {
    recipeKey,
    snapshotLabel: snapshot.label,
    matched: matched.preview,
    total: all.ok ? all.preview.rowCount : matched.preview.rowCount,
    failure: null,
    strip: points?.ok ? stripPoints(points.preview) : [],
  }
}

interface DryRunResult {
  recipeKey: string
  snapshotLabel: string
  matched: ResultPreview
  total: number
  failure: string | null

  strip: StripPoint[]
}

interface StripPoint {
  place: number
  of: number
  value: number
  hit: boolean
}

interface Would {
  icon: IconName

  person?: string
  text: string
  policy: string
}

function wouldList(
  recipe: PipelineRecipe,
  matched: number,
  people: Record<string, string>,
  destinations: (id: string) => string,
  datasetName: (id: string) => string,
): Would[] {
  const rows = (n: number) =>
    t('features.pipelineSimple.dry.flagRows', { count: n })

  return recipe.actions.map((action: RecipeAction): Would => {
    switch (action.kind) {
      case 'flag_rows':
        return {
          icon: 'warn',
          text: d('flag', { count: matched, rows: rows(matched) }),
          policy: t('features.pipelineSimple.catalogue.auto'),
        }
      case 'check_range':
        return {
          icon: 'filter',
          text: d('check', { column: action.column }),
          policy: t('features.pipelineSimple.catalogue.auto'),
        }
      case 'ask':
        return {
          icon: 'user',
          person: people[action.userId],
          text: d(action.mode === 'confirm' ? 'ask' : 'askChoose', {
            person: people[action.userId] ?? '—',
            count: matched,
            rows: rows(matched),
          }),
          policy: d('waits'),
        }
      case 'inbox':
        return {
          icon: 'inbox',
          person: people[action.userId],
          text:
            action.mode === 'review'
              ? d('inboxReview', { person: people[action.userId] ?? '—' })
              : d('inboxTask', {
                  text: action.text,
                  person: people[action.userId] ?? '—',
                }),
          policy: t('features.pipelineSimple.catalogue.auto'),
        }
      case 'expiring':
        return {
          icon: 'tube',
          person: people[action.userId],
          text: d('expiring', {
            person: people[action.userId] ?? '—',
            days: action.days,
          }),
          policy: t('features.pipelineSimple.catalogue.auto'),
        }
      case 'notify':
        return {
          icon: 'comment',
          text: d('notify', { where: destinations(action.subscriptionId) }),
          policy: t('features.pipelineSimple.catalogue.auto'),
        }
      case 'eln_action':
        return {
          icon: 'link',
          text: d('action', {
            action: action.operation.replaceAll('_', ' '),
            count: matched,
            rows: rows(matched),
          }),
          policy:
            action.mode === 'propose'
              ? t('features.pipelineSimple.catalogue.propose')
              : t('features.pipelineSimple.catalogue.perPolicy'),
        }
      case 'append':
        return {
          icon: 'download',
          text: d('append', {
            count: matched,
            dataset: datasetName(action.datasetId),
          }),
          policy: t('features.pipelineSimple.catalogue.auto'),
        }
      case 'create':
        return {
          icon: 'plus',
          text: d('create', { count: matched, dataset: action.datasetName }),
          policy: t('features.pipelineSimple.catalogue.auto'),
        }
    }
  })
}

function MatchTable({
  preview,
  hitColumn,
  unit,
}: {
  preview: ResultPreview
  hitColumn: string
  unit?: string
}) {
  const records = usePreviewRecords(preview.rows)
  const rowKeys = itemKeys(preview.rows)
  const columnKeys = itemKeys(preview.columns)

  return (
    <div className="mt-2 overflow-hidden rounded-md border border-border">
      <Table>
        <TableHeader>
          <TableRow>
            {preview.columns.map((column) => (
              <TableHead
                key={column}
                className={cn(column === hitColumn && 'text-right')}
              >
                {column}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {preview.rows.map((row, index) => (
            <TableRow key={rowKeys[index]}>
              {row.map((cell, cellIndex) => (
                <TableCell
                  key={columnKeys[cellIndex]}
                  className={cn(
                    preview.columns[cellIndex] === hitColumn &&
                      'text-right font-semibold text-warning-text',
                  )}
                >
                  <PreviewValue value={cell} records={records} />
                  {preview.columns[cellIndex] === hitColumn && unit
                    ? ` ${unit}`
                    : ''}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {preview.truncated ? (
        <p className="m-0 border-t border-border-subtle px-2 py-1 text-caption text-fg-muted">
          {d('firstRows', {
            shown: preview.rows.length,
            total: preview.rowCount,
          })}
        </p>
      ) : null}
    </div>
  )
}

function stripPoints(preview: ResultPreview): StripPoint[] {
  const at = (name: string) => preview.columns.indexOf(name)
  const [v, hit, rn, n] = ['v', 'hit', 'rn', 'n'].map(at)

  return preview.rows.flatMap((row) => {
    const value = Number(row[v])
    const place = Number(row[rn])
    const of = Number(row[n])

    return Number.isFinite(value) && Number.isFinite(place) && of > 0
      ? [{ value, place, of, hit: row[hit] === true }]
      : []
  })
}

function thresholdOf(
  recipe: PipelineRecipe,
): { value: number; label: string } | null {
  for (const condition of recipe.conditions) {
    const value = z.number().safeParse(condition.value)

    if (value.success)
      return {
        value: value.data,
        label: `${value.data}${condition.unit ? ` ${condition.unit}` : ''}`,
      }
  }

  return null
}

function Strip({
  points,
  threshold,
  column,
}: {
  points: StripPoint[]
  threshold: { value: number; label: string }
  column: string
}) {
  if (points.length === 0 || threshold.value <= 0) return null

  const scale = 30 / threshold.value
  const y = (value: number) => Math.max(6, Math.min(52.5, 54 - value * scale))

  return (
    <svg
      className="my-2.5 mb-1 block overflow-visible"
      width="100%"
      viewBox="0 0 278 64"
      role="img"
      aria-label={d('stripLabel', { column, count: points.at(0)?.of ?? 0 })}
    >
      <line
        x1="0"
        x2="278"
        y1="24"
        y2="24"
        className="stroke-border-strong"
        strokeDasharray="3 3"
      />
      <text x="0" y="21" className="fill-fg-muted font-sans text-micro">
        {threshold.label}
      </text>
      <line x1="0" x2="278" y1="54" y2="54" className="stroke-border" />
      {points.map((point) => (
        <circle
          key={point.place}
          cx={4 + ((point.place - 1) / Math.max(1, point.of - 1)) * 270}
          cy={y(point.value)}
          r={point.hit ? 3 : 1.9}
          className={point.hit ? 'fill-warning' : 'fill-fg-faint'}
        />
      ))}
      <text x="0" y="63" className="fill-fg-muted font-sans text-micro">
        {d('rowFirst')}
      </text>
      <text
        x="278"
        y="63"
        textAnchor="end"
        className="fill-fg-muted font-sans text-micro"
      >
        {d('rowLast', { count: points.at(0)?.of ?? 0 })}
      </text>
    </svg>
  )
}

function trimmed(
  preview: ResultPreview,
  recipe: PipelineRecipe,
): ResultPreview {
  const wanted = new Set(recipe.conditions.map((c) => c.column))

  const shown = preview.columns
    .map((column, index) => ({ column, index }))
    .filter(({ column }) => !column.startsWith('_sb_'))

  const order = [
    ...shown.filter(({ column }) => !wanted.has(column)).slice(0, 2),
    ...shown.filter(({ column }) => wanted.has(column)),
  ]
    .map(({ index }) => index)
    .slice(0, 4)
    .sort((a, b) => a - b)

  return {
    columns: order.map((i) => preview.columns[i]),
    rows: preview.rows.slice(0, 5).map((row) => order.map((i) => row[i])),
    rowCount: preview.rowCount,
    truncated: preview.rowCount > 5,
  }
}

export function DryRunPanel({
  workspaceId,
  recipe,
  complete,
  datasetLabel,
  people,
  destinations,
  datasetName,
}: {
  workspaceId: string
  recipe: PipelineRecipe

  complete: boolean
  datasetLabel: string
  people: Record<string, string>
  destinations: (id: string) => string
  datasetName: (id: string) => string
}) {
  const snapshot = useLatestSnapshot(
    recipe.when.datasetId,
    recipe.when.instrumentId,
  )

  const [result, setResult] = useState<DryRunResult | null>(null)
  const recipeKey = JSON.stringify(recipe)
  const queryClient = useQueryClient()

  const run = useMutation({
    mutationFn: () => {
      const latest = snapshot.data

      if (!latest) throw new Error(d('noSnapshot'))

      return runDryRun({ workspaceId, recipe, recipeKey, snapshot: latest })
    },
    onSuccess: (next) => {
      setResult(next)
      void queryClient.invalidateQueries({ queryKey: ['ui-port', 'pipelines'] })
    },
  })

  if (recipe.when.event)
    return (
      <EventPreview
        recipe={recipe}
        people={people}
        destinations={destinations}
        datasetName={datasetName}
      />
    )

  const stale = result !== null && result.recipeKey !== recipeKey
  const threshold = thresholdOf(recipe)
  const conditionColumn = recipe.conditions.at(0)?.column ?? ''

  return (
    <DryRunView
      result={result}
      pending={run.isPending}
      error={run.error}
      complete={complete}
      snapshotReady={Boolean(snapshot.data)}
      snapshotLoaded={snapshot.isSuccess}
      snapshotAt={snapshot.data?.createdAt ?? null}
      stale={stale}
      threshold={threshold}
      conditionColumn={conditionColumn}
      recipe={recipe}
      datasetLabel={datasetLabel}
      people={people}
      destinations={destinations}
      datasetName={datasetName}
      onRun={() => run.mutate()}
    />
  )
}

function DryRunHeader({
  result,
  pending,
  complete,
  snapshotReady,
  onRun,
}: {
  result: DryRunResult | null
  pending: boolean
  complete: boolean
  snapshotReady: boolean
  onRun: () => void
}) {
  return (
    <div className="flex items-center gap-2">
      <SectionHeading id="simple-dry" level="group" className="grow truncate">
        {result ? d('title', { snapshot: result.snapshotLabel }) : d('start')}
      </SectionHeading>
      <Button
        size="sm"
        variant="quiet"
        icon="play"
        disabled={!complete || pending || !snapshotReady}
        onClick={onRun}
      >
        {pending ? d('trying') : result ? d('tryAgain') : d('start')}
      </Button>
    </div>
  )
}

function DryRunView({
  result,
  pending,
  error,
  complete,
  snapshotReady,
  snapshotLoaded,
  snapshotAt,
  stale,
  threshold,
  conditionColumn,
  recipe,
  datasetLabel,
  people,
  destinations,
  datasetName,
  onRun,
}: {
  result: DryRunResult | null
  pending: boolean
  error: unknown
  complete: boolean
  snapshotReady: boolean
  snapshotLoaded: boolean
  snapshotAt: string | null
  stale: boolean
  threshold: { value: number; label: string } | null
  conditionColumn: string
  recipe: PipelineRecipe
  datasetLabel: string
  people: Record<string, string>
  destinations: (id: string) => string
  datasetName: (id: string) => string
  onRun: () => void
}) {
  return (
    <>
      <section aria-labelledby="simple-dry" className="flex flex-col gap-2">
        <DryRunHeader
          result={result}
          pending={pending}
          complete={complete}
          snapshotReady={snapshotReady}
          onRun={onRun}
        />
        {!complete ? <Muted>{d('empty')}</Muted> : null}
        {complete && snapshotLoaded && !snapshotReady ? (
          <Muted>{d('noSnapshot')}</Muted>
        ) : null}
        {error ? (
          <Notice tone="warn" icon="warn">
            {d('failed', {
              message: error instanceof Error ? error.message : '',
            })}
          </Notice>
        ) : null}
        {result?.failure ? (
          <Notice tone="warn" icon="warn">
            {d('failed', { message: result.failure })}
          </Notice>
        ) : null}
        {result && !result.failure ? (
          <DryRunReport
            result={result}
            stale={stale}
            threshold={threshold}
            conditionColumn={conditionColumn}
            recipe={recipe}
            snapshotAt={snapshotAt}
            datasetLabel={datasetLabel}
          />
        ) : null}
      </section>
      {result && !result.failure ? (
        <WouldHappen
          result={{
            matched: result.matched.rowCount,
            total: result.total,
            snapshotLabel: result.snapshotLabel,
          }}
          recipe={recipe}
          people={people}
          destinations={destinations}
          datasetName={datasetName}
        />
      ) : null}
    </>
  )
}

function DryRunReport({
  result,
  stale,
  threshold,
  conditionColumn,
  recipe,
  snapshotAt,
  datasetLabel,
}: {
  result: DryRunResult
  stale: boolean
  threshold: { value: number; label: string } | null
  conditionColumn: string
  recipe: PipelineRecipe
  snapshotAt: string | null
  datasetLabel: string
}) {
  const preview = result.matched.columns.length
    ? trimmed(result.matched, recipe)
    : null

  return (
    <>
      {stale ? <Muted className="text-warn-text">{d('stale')}</Muted> : null}
      <div>
        <p className="mx-0 mb-0.5 mt-1 text-title tabular-nums">
          {d('matchOf', {
            matched: result.matched.rowCount,
            total: result.total,
          })}
        </p>
        <Muted>
          {d('latest')} {result.snapshotLabel}
          {snapshotAt ? `, ${formatTime(snapshotAt)}` : ''} · {datasetLabel}
        </Muted>
      </div>
      {threshold ? (
        <Strip
          points={result.strip}
          threshold={threshold}
          column={conditionColumn}
        />
      ) : null}
      {preview ? (
        <MatchTable
          preview={preview}
          hitColumn={conditionColumn}
          unit={recipe.conditions.at(0)?.unit}
        />
      ) : null}
    </>
  )
}

function WouldHappen({
  result,
  recipe,
  people,
  destinations,
  datasetName,
}: {
  result: { matched: number; total: number; snapshotLabel: string }
  recipe: PipelineRecipe
  people: Record<string, string>
  destinations: (id: string) => string
  datasetName: (id: string) => string
}) {
  const items = wouldList(
    recipe,
    result.matched,
    people,
    destinations,
    datasetName,
  )

  const keys = itemKeys(items)

  return (
    <section aria-labelledby="simple-would">
      <SectionHeading id="simple-would" as="h3" level="small" className="mb-2">
        {d('would')}
      </SectionHeading>
      <ul className="m-0 flex list-none flex-col p-0">
        {items.map((item, index) => (
          <li
            key={keys[index]}
            className="grid min-h-8 grid-cols-[22px_1fr_auto] items-center gap-2 border-b border-border-subtle text-caption last:border-b-0"
          >
            {item.person ? (
              <Avatar
                name={item.person}
                size="xs"
                tone="review"
                className="justify-self-center"
              />
            ) : (
              <Icon
                name={item.icon}
                size={14}
                className="justify-self-center text-fg-muted"
              />
            )}
            <span>{item.text}</span>
            <span className="text-caption text-fg-muted">{item.policy}</span>
          </li>
        ))}
      </ul>
      <Notice tone="info" icon={false} className="mt-2.5">
        {result.snapshotLabel
          ? d('nothing', { snapshot: result.snapshotLabel })
          : d('eventNothing')}
      </Notice>
    </section>
  )
}

function EventPreview({
  recipe,
  people,
  destinations,
  datasetName,
}: {
  recipe: PipelineRecipe
  people: Record<string, string>
  destinations: (id: string) => string
  datasetName: (id: string) => string
}) {
  const { event } = recipe.when

  const named =
    event && event !== 'weekly'
      ? { ...people, [EVENT_PERSON]: words('recipe.eventPerson')(event) }
      : people

  return (
    <section aria-labelledby="simple-event" className="flex flex-col gap-2">
      <SectionHeading id="simple-event" level="group">
        {d('eventTitle')}
      </SectionHeading>
      <Muted>{d('eventNote')}</Muted>
      <WouldHappen
        result={{ matched: 1, total: 1, snapshotLabel: '' }}
        recipe={recipe}
        people={named}
        destinations={destinations}
        datasetName={datasetName}
      />
    </section>
  )
}
