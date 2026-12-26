import { RECIPE_SOURCE_INPUT, START_EVENT_TYPES } from './recipe'
import type { PipelineRecipe } from './recipe'
import type { PipelineScheduleWire } from '../types'

type StoredStart = Pick<PipelineScheduleWire, 'kind' | 'spec'>

export type StartSpec = {
  eventType?: string
  datasetId?: string
  instrumentId?: string
  inputName?: string
  missedRunPolicy?: string
  cron?: string
  timeZone?: string
}

export interface StartPlan {
  kind: 'event' | 'cron'
  spec: StartSpec
}

export function startPlan(
  recipe: PipelineRecipe,
  timeZone: string,
): StartPlan | null {
  const { event, datasetId, instrumentId, weekday } = recipe.when

  if (event === 'weekly')
    return {
      kind: 'cron',
      spec: { cron: `0 9 * * ${weekday ?? 1}`, timeZone },
    }

  if (event)
    return { kind: 'event', spec: { eventType: START_EVENT_TYPES[event] } }

  if (!datasetId) return null

  const spec = {
    eventType: 'dataset.versioned',
    datasetId,
    inputName: RECIPE_SOURCE_INPUT,
    missedRunPolicy: 'run_once',
  }

  return {
    kind: 'event',
    spec: instrumentId ? { ...spec, instrumentId } : spec,
  }
}

export interface StartChanges<Start> {
  add: StartPlan | null
  remove: Start[]
}

/**
 * The starts to add and remove so a pipeline starts the way its recipe reads.
 * Only a changed "When" moves them: a start someone removed on Starts and runs
 * stays removed when they save another edit.
 */
export function startChanges<Start extends StoredStart>(
  recipe: PipelineRecipe,
  before: PipelineRecipe | null,
  starts: readonly Start[],
  timeZone: string,
): StartChanges<Start> {
  if (before && JSON.stringify(before.when) === JSON.stringify(recipe.when))
    return { add: null, remove: [] }

  return {
    add: starts.some((start) => startsRecipe(start, recipe))
      ? null
      : startPlan(recipe, timeZone),
    remove: before
      ? starts.filter(
          (start) =>
            startsRecipe(start, before) && !startsRecipe(start, recipe),
        )
      : [],
  }
}

export function startsRecipe(
  stored: StoredStart,
  recipe: PipelineRecipe,
): boolean {
  const { event, datasetId, instrumentId, weekday } = recipe.when

  if (event === 'weekly')
    return (
      stored.kind === 'cron' && stored.spec.cron === `0 9 * * ${weekday ?? 1}`
    )

  if (event)
    return (
      stored.kind === 'event' &&
      stored.spec.eventType === START_EVENT_TYPES[event]
    )

  return (
    stored.kind === 'event' &&
    stored.spec.eventType === 'dataset.versioned' &&
    stored.spec.datasetId === datasetId &&
    (stored.spec.instrumentId ?? undefined) === instrumentId
  )
}
