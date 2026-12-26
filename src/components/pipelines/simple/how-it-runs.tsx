import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'

import { Button } from '#/components/ui/button'
import { toast } from '#/components/ui/sonner'
import {
  pipelineDataQueryKeys,
  useSchedules,
} from '#/components/pipelines/pipelines-data'
import { words } from '#/lib/pipelines/simple/words'
import { notebookDataClient } from '#/lib/notebook-data'
import { createPipelineSchedule } from '#/lib/pipelines/data'
import { startPlan, startsRecipe } from '#/lib/pipelines/simple/start'
import type { PipelineRecipe } from '#/lib/pipelines/simple/recipe'
import { TokenDraft, TokenSelect } from './token'
import { formatNumber, readWithin } from '../use-draft-text'
import { useStartRulesSet } from '../starts/starts-data'
import { Card } from '#/components/ui/card'
import { SectionHeading } from '#/components/ui/section-heading'
import { DescriptionList } from '#/components/ui/layout'

const h = words('how')

function startsText(recipe: PipelineRecipe, datasetLabel: string): string {
  const { event, weekday } = recipe.when

  if (event === 'weekly')
    return h('startsWeekly', {
      day: words('recipe.days')(String(weekday ?? 1)),
    })

  if (event) return h('startsEvent', { event: words('recipe.start')(event) })

  return h('startsSnapshot', { dataset: datasetLabel })
}

type AskAction = Extract<PipelineRecipe['actions'][number], { kind: 'ask' }>

function StartsValue({
  listening,
  startsOnSave,
  recipe,
  datasetLabel,
  canAdd,
  adding,
  onAdd,
}: {
  listening: boolean
  startsOnSave: boolean
  recipe: PipelineRecipe
  datasetLabel: string
  canAdd: boolean
  adding: boolean
  onAdd: () => void
}) {
  if (listening || startsOnSave) return <>{startsText(recipe, datasetLabel)}</>

  return (
    <span className="flex flex-wrap items-center gap-2">
      {h('startsNone')}
      {canAdd ? (
        <Button size="sm" disabled={adding} onClick={onAdd}>
          {adding ? h('addingStart') : h('addStart')}
        </Button>
      ) : null}
    </span>
  )
}

function AwayValue({
  ask,
  recipe,
  readOnly,
  onChange,
}: {
  ask: AskAction
  recipe: PipelineRecipe
  readOnly?: boolean
  onChange?: (recipe: PipelineRecipe) => void
}) {
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {readOnly || !onChange ? (
        ask.noAnswer === 'reask' ? (
          h('awayReask', { hours: ask.hours })
        ) : (
          h('awayFail', { hours: ask.hours })
        )
      ) : (
        <>
          <TokenSelect
            label={h('awayChoice')}
            value={ask.noAnswer}
            placeholder=""
            options={[
              { value: 'reask', label: h('awayReaskShort') },
              { value: 'fail', label: h('awayFailShort') },
            ]}
            onChange={(noAnswer) =>
              onChange({
                ...recipe,
                actions: recipe.actions.map((action) =>
                  action.kind === 'ask'
                    ? // SAFETY: the select offers only these two choices.
                      { ...action, noAnswer: noAnswer as 'reask' | 'fail' }
                    : action,
                ),
              })
            }
          />
          <span>{h('awayAfter')}</span>
          <TokenDraft
            label={h('awayHours')}
            type="number"
            value={ask.hours}
            suffix="h"
            format={formatNumber}
            parse={readWithin(168)}
            onChange={(hours) =>
              onChange({
                ...recipe,
                actions: recipe.actions.map((action) =>
                  action.kind === 'ask' ? { ...action, hours } : action,
                ),
              })
            }
          />
          <span>{ask.noAnswer === 'reask' ? h('awayThenStop') : ''}</span>
        </>
      )}
    </span>
  )
}

export function HowItRuns({
  pipelineId,
  workspaceId,
  recipe,
  datasetLabel,
  pipelineLink,
  onChange,
  readOnly = false,
  startsOnSave = false,
}: {
  pipelineId: string
  workspaceId: string
  recipe: PipelineRecipe
  datasetLabel: string

  pipelineLink: string
  onChange?: (recipe: PipelineRecipe) => void
  readOnly?: boolean
  /** The next save adds this start. */
  startsOnSave?: boolean
}) {
  const schedules = useSchedules(pipelineId)
  const rulesSet = useStartRulesSet(pipelineId)
  const queryClient = useQueryClient()
  const ask = recipe.actions.find((a) => a.kind === 'ask')

  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const plan = startPlan(recipe, timeZone)

  const listening = (schedules.data ?? []).some((s) => startsRecipe(s, recipe))

  const addStart = useMutation({
    mutationFn: () => {
      if (!plan) throw new Error(h('startNone'))

      return createPipelineSchedule(notebookDataClient, {
        workspaceId,
        definitionId: pipelineId,
        kind: plan.kind,
        spec: plan.spec,
      })
    },
    onSuccess: () => {
      toast(h('startAdded'))
      void queryClient.invalidateQueries({
        queryKey: pipelineDataQueryKeys.schedules(pipelineId),
      })
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : h('startNone')),
  })

  return (
    <Card
      render={<section />}
      aria-labelledby="simple-how"
      className="px-4 py-3.5"
    >
      <SectionHeading
        as="h3"
        level="small"
        id="simple-how"
        className="mb-2"
        action={
          <Link to={pipelineLink} className="text-caption">
            {h('change')}
          </Link>
        }
      >
        {h('title')}
      </SectionHeading>
      <DescriptionList
        labelWidth={132}
        className="gap-x-0 max-md:!grid-cols-1 [&_dd]:font-normal"
        items={[
          [
            h('starts'),
            <StartsValue
              key="starts"
              listening={listening}
              startsOnSave={startsOnSave && Boolean(plan)}
              recipe={recipe}
              datasetLabel={datasetLabel}
              canAdd={Boolean(plan)}
              adding={addStart.isPending}
              onAdd={() => addStart.mutate()}
            />,
          ],
          [
            h('runGoing'),
            rulesSet || plan?.kind === 'cron'
              ? h('runGoingText')
              : h('runGoingTogether'),
          ],
          ...(ask
            ? [
                [
                  h('away'),
                  <AwayValue
                    key="away"
                    ask={ask}
                    recipe={recipe}
                    readOnly={readOnly}
                    onChange={onChange}
                  />,
                ] satisfies [React.ReactNode, React.ReactNode],
              ]
            : []),
          [h('every'), h('everyText')],
        ]}
      />
    </Card>
  )
}
