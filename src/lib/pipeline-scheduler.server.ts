import { z } from 'zod'

import { PooledClient } from '#/db/pool.server'
import { logger } from './logger'
import type { QueryResultRow } from 'pg'

import { env } from '#/env.server'
import { metrics } from '#/lib/metrics'
import {
  expirePipelinePrompts,
  releaseSettledRunArtefacts,
} from './pipeline-execute.server'
import { enqueuePipelineRun, wakePipelineWorker } from './pipeline-queue.server'
import { wakeRemoteJobRuns } from './pipeline-remote-sweep.server'
import { producerForTriggerEvent } from './pipeline-trigger-producers'
import {
  MISSED_RUN_GRACE_MINUTES,
  nextRunAt,
  normalizeTriggerEventName,
  specBindings,
} from './pipeline-schedule'
import type {
  CronSpec,
  DailySpec,
  IntervalSpec,
  ScheduleSpecCommon,
} from './pipeline-schedule'
import { batchIsReady, judgeStart } from './pipelines/start-rules'
import type { StartVerdict } from './pipelines/start-rules'
import { loadStartRules, runGoing } from './pipelines/start-rules.server'

const SCHEDULE_COLUMNS = `id, workspace_id, definition_id, kind, spec, enabled,
  last_run_at, next_run_at, last_evaluated_at, last_evaluated_sequence,
  input_watermarks, created_by_user_id`

const SCHEDULE_COLUMNS_S = SCHEDULE_COLUMNS.split(',')
  .map((column) => `s.${column.trim()}`)
  .join(', ')

const SWEEP_INTERVAL_MS = 60_000
const MAX_EVENTS_PER_SWEEP = 20
const EVENT_RETRY_BUDGET = 3
const STALE_THRESHOLD_SECONDS = 900
const MAX_STALE_RECOVERIES_PER_SWEEP = 5

interface QueryResult<T extends QueryResultRow> {
  rows: T[]
}

export interface SchedulerConnection {
  query: <T extends QueryResultRow>(
    text: string,
    values?: unknown[],
  ) => Promise<QueryResult<T>>
  begin: () => Promise<void>
  commit: () => Promise<void>
  rollback: () => Promise<void>
  end: () => Promise<void>
}

export interface PipelineSchedulerDeps {
  connect: () => Promise<SchedulerConnection>

  run: (actor: string, runId: string) => Promise<void>
}

type SchedulerJsonValue =
  | string
  | number
  | boolean
  | null
  | SchedulerJsonValue[]
  | { [key: string]: SchedulerJsonValue }

type SchedulerJsonObject = Record<string, SchedulerJsonValue>

interface ScheduleRow {
  id: string
  workspace_id: string
  definition_id: string
  kind: 'interval' | 'daily' | 'event'

  spec: unknown
  enabled: boolean
  last_run_at: string | null
  next_run_at: string | null
  last_evaluated_at: string | null
  last_evaluated_sequence: string | null
  input_watermarks: Record<string, string> | null
  created_by_user_id: string | null
}

interface ChangeEventRow {
  id: string
  entity_uuid: string
  sequence: string
  created_at: string
}

interface RunRow {
  id: string
  status: string
  started_at: string

  job_live: boolean
  input_versions: Record<string, string>
}

interface StartFailure {
  message?: string
}

interface StaleRun {
  id: string
  trigger_occurrence_id: string
  definition_version_id: string
  input_versions: Record<string, string>
  parameters: SchedulerJsonObject
}

export async function sweepPipelines(
  deps: PipelineSchedulerDeps,
  now: Date = new Date(),
): Promise<number> {
  const sweepStarted = Date.now()
  let started = 0
  let recovered = 0
  let rows: ScheduleRow[]

  // Release the listing connection before the loop: every per-schedule
  // helper opens its own connection, so holding this one open would pin a
  // pooled client for the whole sweep.
  const conn = await deps.connect()

  try {
    await conn.begin()

    const listing = await conn.query<ScheduleRow>(
      `SELECT ${SCHEDULE_COLUMNS_S}
         FROM api.pipeline_schedules s
         JOIN api.pipeline_definitions d ON d.id = s.definition_id
        WHERE s.enabled AND d.lifecycle = 'active'
        ORDER BY s.id`,
    )

    await conn.commit()
    rows = listing.rows
  } catch (error) {
    await conn.rollback().catch(() => {})
    throw error
  } finally {
    await conn.end()
  }

  for (const schedule of rows) {
    try {
      if (schedule.kind === 'event') {
        const outcome = await sweepEventSchedule(deps, schedule, now)
        started += outcome.fired
        recovered += outcome.recovered
      } else {
        const due = schedule.next_run_at
          ? new Date(schedule.next_run_at).getTime() <= now.getTime()
          : true

        if (due) {
          const outcome = await sweepTimedSchedule(deps, schedule, now)
          started += outcome.fired
          recovered += outcome.recovered
        } else {
          const outcome = await sweepStaleRecovery(deps, schedule)
          started += outcome.fired
          recovered += outcome.recovered
        }
      }
    } catch (error) {
      logger.warn('pipeline schedule item failed', {
        scheduleId: schedule.id,
        kind: schedule.kind,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  metrics.schedulerSweepDuration.observe({}, (Date.now() - sweepStarted) / 1000)

  if (started > 0) metrics.schedulerDueOccurrences.inc({}, started)

  if (recovered > 0) metrics.schedulerRecoveredOccurrences.inc({}, recovered)

  return started
}

async function sweepTimedSchedule(
  deps: PipelineSchedulerDeps,
  schedule: ScheduleRow,
  now: Date,
): Promise<{ fired: number; recovered: number }> {
  const conn = await deps.connect()
  const startedRunIds: string[] = []
  let recovered = 0

  try {
    await conn.begin()

    const { rows } = await conn.query<ScheduleRow>(
      `SELECT ${SCHEDULE_COLUMNS}
         FROM api.pipeline_schedules WHERE id = $1 FOR UPDATE`,
      [schedule.id],
    )

    const locked = rows.at(0)

    if (!locked || !locked.enabled || locked.kind === 'event') {
      await conn.rollback()

      return { fired: 0, recovered: 0 }
    }

    await setScheduleClaims(conn, locked)

    const versionId = await resolveLatestPublishedVersion(
      conn,
      locked.definition_id,
    )

    const stale = await recoverStaleRuns(conn, locked)
    recovered += stale.length

    for (const s of stale) {
      const retryRunId = await startScheduledRun(
        conn,
        locked,
        s.definition_version_id,
        s.input_versions,
        s.parameters,
        'scheduled',
        s.trigger_occurrence_id,
        s.id,
      )

      if (retryRunId) startedRunIds.push(retryRunId)
    }

    const due = locked.next_run_at
      ? new Date(locked.next_run_at).getTime() <= now.getTime()
      : true

    if (due) {
      const runId = await handleDueTick(
        conn,
        locked,
        versionId,
        now,
        startedRunIds,
      )

      if (runId) startedRunIds.push(runId)
    }

    await conn.commit()
  } finally {
    await conn.end()
  }

  const creator = schedule.created_by_user_id ?? 'system'

  await Promise.all(startedRunIds.map((runId) => deps.run(creator, runId)))

  return { fired: startedRunIds.length, recovered }
}

type TimedSpec = (IntervalSpec | DailySpec | CronSpec) & ScheduleSpecCommon

async function handleDueTick(
  conn: SchedulerConnection,
  locked: ScheduleRow,
  versionId: string | null,
  now: Date,
  retriedRunIds: string[],
): Promise<string | null> {
  // SAFETY: `nextRunAt` and `validateScheduleSpec` decode the stored spec before any field of it is read; a timed row carries exactly the timed spec keys.
  const spec = locked.spec as TimedSpec
  const occurrenceId = scheduledOccurrenceId(locked.id, locked.next_run_at)

  const { rules, set: rulesSet } = await loadStartRules(
    conn,
    locked.definition_id,
  )

  const advance = () =>
    conn.query(
      `UPDATE api.pipeline_schedules
          SET next_run_at = $2, updated_at = now()
        WHERE id = $1`,
      [locked.id, nextDue(locked, now)],
    )

  if (!versionId) {
    await recordActivity(
      conn,
      locked,
      'skipped_no_version',
      occurrenceId,
      'The pipeline has no published version, so nothing was run.',
    )
    await advance()

    return null
  }

  const prior = await latestRunForOccurrence(
    conn,
    locked.workspace_id,
    occurrenceId,
  )

  if (prior && prior.status === 'succeeded') {
    await advance()

    return null
  }

  if (
    prior &&
    prior.status === 'running' &&
    (prior.job_live || !isStale(prior.started_at))
  ) {
    await advance()

    return null
  }

  const lateMs = locked.next_run_at
    ? now.getTime() - new Date(locked.next_run_at).getTime()
    : 0

  if (
    !prior &&
    (rulesSet ? rules.missedRuns : spec.missedRunPolicy) === 'skip' &&
    lateMs > MISSED_RUN_GRACE_MINUTES * 60_000
  ) {
    const missed = countMissedTicks(locked, now)
    await recordActivity(
      conn,
      locked,
      'skipped_missed',
      occurrenceId,
      missed > 1
        ? `${missed} scheduled runs were missed and skipped, as this trigger is set to.`
        : 'A scheduled run was missed and skipped, as this trigger is set to.',
      { missed, dueAt: locked.next_run_at },
    )
    await advance()

    return null
  }

  const going = rulesSet
    ? prior
      ? null
      : await runGoing(conn, locked.definition_id, retriedRunIds)
    : null

  if (
    !prior &&
    (going || (await hasFreshRunningRun(conn, locked.id, retriedRunIds)))
  ) {
    await recordActivity(
      conn,
      locked,
      'skipped_overlap',
      occurrenceId,
      'The previous run was still going, so this one was skipped.',
      going ? { blockingRunId: going.id } : {},
    )
    await advance()

    return null
  }

  const verdict = prior
    ? { pass: true as const }
    : judgeStart(rules, { at: now, source: 'schedule' })

  if (!verdict.pass) {
    await recordActivity(
      conn,
      locked,
      'skipped_condition',
      occurrenceId,
      `${verdict.reason}, so this start was skipped.`,
      { condition: verdict.condition },
    )
    await advance()

    return null
  }

  let inputVersions: Record<string, string>
  let watermarks: Record<string, string> = {}

  if (prior) {
    inputVersions = prior.input_versions
  } else {
    const resolved = await resolveScheduleInputs(conn, locked, spec)

    if (resolved.skip) {
      await recordActivity(
        conn,
        locked,
        resolved.skip.kind,
        occurrenceId,
        resolved.skip.message,
      )
      await advance()

      return null
    }

    inputVersions = resolved.versions
    watermarks = resolved.watermarks
  }

  const failure: StartFailure = {}

  const runId = await startScheduledRun(
    conn,
    locked,
    versionId,
    inputVersions,
    spec.parameters,
    'scheduled',
    occurrenceId,
    prior?.id ?? null,
    failure,
  )

  if (runId) {
    await conn.query(
      `UPDATE api.pipeline_schedules
          SET last_run_at = now(), next_run_at = $2, updated_at = now(),
              input_watermarks = input_watermarks || $3::jsonb
        WHERE id = $1`,
      [locked.id, nextDue(locked, now), JSON.stringify(watermarks)],
    )

    await recordActivity(
      conn,
      locked,
      'started',
      occurrenceId,
      prior ? 'Started again after a failed attempt.' : 'Started on schedule.',
      {},
      { runId },
    )

    return runId
  }

  await recordActivity(
    conn,
    locked,
    'start_failed',
    occurrenceId,
    failure.message ?? 'The run could not be started.',
  )
  await advance()

  return null
}

async function sweepStaleRecovery(
  deps: PipelineSchedulerDeps,
  schedule: ScheduleRow,
): Promise<{ fired: number; recovered: number }> {
  const conn = await deps.connect()
  const startedRunIds: string[] = []
  let recovered = 0

  try {
    await conn.begin()

    const { rows } = await conn.query<ScheduleRow>(
      `SELECT ${SCHEDULE_COLUMNS}
         FROM api.pipeline_schedules WHERE id = $1 FOR UPDATE`,
      [schedule.id],
    )

    const locked = rows.at(0)

    if (!locked || !locked.enabled || locked.kind === 'event') {
      await conn.rollback()

      return { fired: 0, recovered: 0 }
    }

    await setScheduleClaims(conn, locked)

    const stale = await recoverStaleRuns(conn, locked)
    recovered += stale.length

    for (const s of stale) {
      const retryRunId = await startScheduledRun(
        conn,
        locked,
        s.definition_version_id,
        s.input_versions,
        s.parameters,
        'scheduled',
        s.trigger_occurrence_id,
        s.id,
      )

      if (retryRunId) startedRunIds.push(retryRunId)
    }

    await conn.commit()
  } finally {
    await conn.end()
  }

  const creator = schedule.created_by_user_id ?? 'system'

  await Promise.all(startedRunIds.map((runId) => deps.run(creator, runId)))

  return { fired: startedRunIds.length, recovered }
}

async function sweepEventSchedule(
  deps: PipelineSchedulerDeps,
  schedule: ScheduleRow,
  now: Date,
): Promise<{ fired: number; recovered: number }> {
  const conn = await deps.connect()
  const startedRunIds: string[] = []
  let fired = 0
  let recovered = 0

  try {
    await conn.begin()

    const { rows } = await conn.query<ScheduleRow>(
      `SELECT ${SCHEDULE_COLUMNS}
         FROM api.pipeline_schedules WHERE id = $1 FOR UPDATE`,
      [schedule.id],
    )

    const locked = rows.at(0)

    if (!locked || !locked.enabled || locked.kind !== 'event') {
      await conn.rollback()

      return { fired: 0, recovered: 0 }
    }

    await setScheduleClaims(conn, locked)

    const stale = await recoverStaleRuns(conn, locked)
    recovered += stale.length

    for (const s of stale) {
      const retryRunId = await startScheduledRun(
        conn,
        locked,
        s.definition_version_id,
        s.input_versions,
        s.parameters,
        'event',
        s.trigger_occurrence_id,
        s.id,
      )

      if (retryRunId) startedRunIds.push(retryRunId)
    }

    // SAFETY: an event schedule row's spec is written by the schedule editor through `validateScheduleSpec`, which accepts exactly these trigger keys.
    const spec = locked.spec as {
      eventType?: string | null
      datasetId?: string | null
      instrumentId?: string | null
      inputName?: string
      inputVersions?: Record<string, string>
      parameters?: SchedulerJsonObject
    } & ScheduleSpecCommon

    const triggerEvent = normalizeTriggerEventName(spec.eventType)
    const producer = producerForTriggerEvent(spec.eventType)

    if (!triggerEvent || !producer) {
      await conn.rollback()

      return { fired, recovered }
    }

    const cursor = Number(locked.last_evaluated_sequence ?? 0)

    const datasetFilter =
      triggerEvent === 'dataset.versioned' ? (spec.datasetId ?? null) : null

    const instrumentFilter =
      triggerEvent === 'dataset.versioned' ? (spec.instrumentId ?? null) : null

    const events = await conn.query<ChangeEventRow>(
      `SELECT id, entity_uuid, sequence, created_at
         FROM api.change_events
        WHERE workspace_id = $1
          AND entity_type = $2
          AND operation = $3
          AND sequence > $4::bigint
          AND ($5::uuid IS NULL OR payload->>'datasetId' IS NULL
               OR (payload->>'datasetId')::uuid = $5::uuid)
          AND ($6::uuid IS NULL OR EXISTS (
                SELECT 1 FROM api.dataset_imports di
                 WHERE di.workspace_id = api.change_events.workspace_id
                   AND di.snapshot_version_id = api.change_events.entity_uuid
                   AND di.instrument_id = $6::uuid))
          AND ($7::text IS NULL OR payload->>$7::text = $8::text)
          AND ($9::text IS NULL OR payload->>$9::text IS DISTINCT FROM $10::text)
          -- A run event never starts its own pipeline again, directly or
          -- through other pipelines it started: the chain of runs that led to
          -- this one (each started by the run event before it) must not
          -- include this schedule's pipeline, or it would loop for ever.
          AND (api.change_events.entity_type <> 'pipeline_run' OR NOT EXISTS (
                WITH RECURSIVE chain(run_id, depth) AS (
                  SELECT api.change_events.entity_uuid, 0
                  UNION ALL
                  SELECT parent.entity_uuid, chain.depth + 1
                    FROM chain
                    JOIN api.pipeline_runs r ON r.id = chain.run_id
                    JOIN api.change_events parent
                      ON parent.id = CASE
                           WHEN r.trigger_occurrence_id LIKE 'evt:%'
                           THEN split_part(r.trigger_occurrence_id, ':', 2)::uuid
                         END
                     AND parent.entity_type = 'pipeline_run'
                   WHERE chain.depth < 50)
                SELECT 1 FROM chain
                  JOIN api.pipeline_runs r ON r.id = chain.run_id
                  JOIN api.pipeline_definition_versions v
                    ON v.id = r.definition_version_id
                 WHERE v.definition_id = $11::uuid))
        ORDER BY sequence
        LIMIT ${MAX_EVENTS_PER_SWEEP}`,
      [
        locked.workspace_id,
        producer.entityType,
        producer.operation,
        cursor,
        datasetFilter,
        instrumentFilter,
        producer.when?.equals !== undefined ? producer.when.key : null,
        producer.when?.equals ?? null,
        producer.when?.notEquals !== undefined ? producer.when.key : null,
        producer.when?.notEquals ?? null,
        locked.definition_id,
      ],
    )

    const inputName =
      triggerEvent === 'dataset.versioned'
        ? (spec.inputName ?? (await firstInputName(locked.definition_id, conn)))
        : spec.inputName

    const { rules, set: rulesSet } = await loadStartRules(
      conn,
      locked.definition_id,
    )

    await conn.commit()

    const creator = locked.created_by_user_id ?? 'system'

    await Promise.all(startedRunIds.map((runId) => deps.run(creator, runId)))

    fired += startedRunIds.length

    let pending = events.rows
    let joined: ChangeEventRow[] = []

    if (rulesSet && rules.waitMinutes > 0 && pending.length > 0) {
      const last = pending[pending.length - 1]

      if (!batchIsReady(rules, new Date(last.created_at), now)) {
        await conn.begin()
        await noteBatched(conn, locked, pending, triggerEvent)
        await conn.commit()

        return { fired, recovered }
      }

      joined = pending.slice(0, -1)
      pending = [last]
    }

    for (const event of pending) {
      await conn.begin()

      const { rows: fresh } = await conn.query<{
        last_evaluated_sequence: string | null
      }>(
        `SELECT last_evaluated_sequence FROM api.pipeline_schedules WHERE id = $1 FOR UPDATE`,
        [locked.id],
      )

      const currentCursor = Number(fresh.at(0)?.last_evaluated_sequence ?? 0)

      if (Number(event.sequence) <= currentCursor) {
        await conn.rollback()
        continue
      }

      const eventVersionId = await resolveLatestPublishedVersion(
        conn,
        locked.definition_id,
      )

      if (!eventVersionId) {
        await conn.rollback()
        break
      }

      const occurrenceId = eventOccurrenceId(event.id, locked.id)

      const prior = await latestRunForOccurrence(
        conn,
        locked.workspace_id,
        occurrenceId,
      )

      const heard = await describeEvent(
        conn,
        locked,
        event,
        joined,
        triggerEvent,
      )

      if (rulesSet && !prior) {
        const going = await runGoing(conn, locked.definition_id)

        const verdict = judgeStart(rules, {
          at: now,
          source: 'event',
          newRows: heard.newRows,
        })

        const skip = going
          ? {
              kind: 'skipped_overlap' as const,
              message: 'A run was still going, so this start was skipped.',
            }
          : verdict.pass
            ? null
            : {
                kind: 'skipped_condition' as const,
                message: `${verdict.reason}, so this start was skipped.`,
              }

        if (skip) {
          await recordActivity(
            conn,
            locked,
            skip.kind,
            occurrenceId,
            skip.message,
            skipDetail(going, verdict, heard.newRows ?? 0),
            { label: heard.label },
          )
          await settleBatched(conn, locked, joined, skip.kind, skip.message)
          await advanceEventCursor(conn, locked.id, event.sequence)
          await conn.commit()
          continue
        }
      }

      const failure: StartFailure = {}
      let inputVersions: Record<string, string> | null

      if (prior?.status === 'failed') {
        inputVersions = prior.input_versions
      } else {
        const resolved = await resolveScheduleInputs(
          conn,
          locked,
          spec,
          inputName ? { name: inputName, versionId: event.entity_uuid } : null,
        )

        inputVersions = resolved.skip ? null : resolved.versions

        if (resolved.skip) failure.message = resolved.skip.message
      }

      const runId = inputVersions
        ? await startScheduledRun(
            conn,
            locked,
            eventVersionId,
            inputVersions,
            {
              ...spec.parameters,
              ...(await eventParameters(
                conn,
                triggerEvent,
                event.entity_uuid,
                eventVersionId,
              )),
            },
            'event',
            occurrenceId,
            prior?.status === 'failed' ? prior.id : null,
            failure,
          )
        : null

      if (runId) {
        await advanceEventCursor(conn, locked.id, event.sequence)
        await clearTriggerFailure(conn, locked.workspace_id, occurrenceId)

        await recordActivity(
          conn,
          locked,
          'started',
          occurrenceId,
          startedMessage(rulesSet, rules.waitMinutes, joined.length),
          { newRows: heard.newRows, joined: joined.length },
          { label: heard.label, runId },
        )
        await settleBatched(
          conn,
          locked,
          joined,
          'batched',
          'Joined the next run while waiting.',
        )

        await conn.commit()
        metrics.schedulerEventsProcessed.inc()
        const runCreator = locked.created_by_user_id ?? 'system'
        await deps.run(runCreator, runId)
        fired += 1
      } else {
        await recordActivity(
          conn,
          locked,
          inputVersions ? 'start_failed' : 'input_unresolved',
          occurrenceId,
          failure.message ?? 'The run could not be started.',
          { eventId: event.id },
        )

        const exhausted = await recordTriggerFailure(
          conn,
          locked,
          occurrenceId,
          event.id,
          'run_start_failed',
          failure.message ?? 'Scheduled run could not be started.',
        )

        if (exhausted) {
          await advanceEventCursor(conn, locked.id, event.sequence)
          await conn.commit()
        } else {
          await conn.commit()
          break
        }
      }
    }

    return { fired, recovered }
  } finally {
    await conn.end()
  }
}

async function eventParameters(
  conn: SchedulerConnection,
  triggerEvent: string,
  entityId: string,
  versionId: string,
): Promise<SchedulerJsonObject> {
  const { rows: asked } = await conn.query<{ asked: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM api.pipeline_definition_versions v,
              jsonb_array_elements(coalesce(v.configuration->'parameters', '[]'::jsonb)) p
        WHERE v.id = $1 AND p->>'name' = 'event_person') AS asked`,
    [versionId],
  )

  if (!asked.at(0)?.asked) return {}

  const query =
    triggerEvent === 'pipeline.run.failed'
      ? `SELECT d.created_by_user_id AS person,
                (coalesce(d.display_id || ' ', '') || d.name || ' failed') AS subject
           FROM api.pipeline_runs r
           JOIN api.pipeline_definition_versions v ON v.id = r.definition_version_id
           JOIN api.pipeline_definitions d ON d.id = v.definition_id
          WHERE r.id = $1`
      : triggerEvent === 'review.decided'
        ? `SELECT s.submitted_by_user_id AS person,
                  ('Review decided: ' || d.decision) AS subject
             FROM api.review_decisions d
             JOIN api.review_submissions s ON s.id = d.submission_id
            WHERE d.id = $1`
        : null

  if (!query) return {}

  const { rows } = await conn.query<{ person: string | null; subject: string }>(
    query,
    [entityId],
  )

  const found = rows.at(0)

  return found?.person
    ? { event_person: found.person, event_subject: found.subject }
    : {}
}

function scheduledOccurrenceId(
  scheduleId: string,
  dueAt: string | null,
): string {
  const due = dueAt
    ? new Date(dueAt).toISOString().replace(/[:.]/g, '-')
    : new Date().toISOString().replace(/[:.]/g, '-')

  return `sched:${scheduleId}:${due}`
}

// One event can start several pipelines, and a run's occurrence is unique in
// the workspace, so the schedule is part of it. Without it the second pipeline
// that listens to an event is refused as a repeat of the first one's run.
function eventOccurrenceId(eventId: string, scheduleId: string): string {
  return `evt:${eventId}:${scheduleId}`
}

function isStale(startedAt: string): boolean {
  return (
    Date.now() - new Date(startedAt).getTime() > STALE_THRESHOLD_SECONDS * 1000
  )
}

async function latestRunForOccurrence(
  conn: SchedulerConnection,
  workspaceId: string,
  occurrenceId: string,
): Promise<RunRow | null> {
  const { rows } = await conn.query<RunRow>(
    `SELECT id, status, started_at, input_versions,
            internal.pipeline_run_job_is_live(id) AS job_live
       FROM api.pipeline_runs
      WHERE workspace_id = $1 AND trigger_occurrence_id = $2
      ORDER BY started_at DESC LIMIT 1`,
    [workspaceId, occurrenceId],
  )

  return rows.at(0) ?? null
}

async function recoverStaleRuns(
  conn: SchedulerConnection,
  schedule: ScheduleRow,
): Promise<StaleRun[]> {
  const { rows } = await conn.query<{
    id: string
    trigger_occurrence_id: string
    definition_version_id: string
    input_versions: Record<string, string>
    parameters: SchedulerJsonObject
  }>(
    `SELECT id, trigger_occurrence_id, definition_version_id,
            input_versions, parameters
       FROM api.pipeline_runs
      WHERE schedule_id = $1
        AND status = 'running'
        AND started_at < clock_timestamp() - ($2 || ' seconds')::interval
        AND NOT internal.pipeline_run_job_is_live(id)
      ORDER BY started_at
      LIMIT ${MAX_STALE_RECOVERIES_PER_SWEEP}`,
    [schedule.id, STALE_THRESHOLD_SECONDS],
  )

  for (const run of rows) {
    await conn
      .query(
        `SELECT api.append_pipeline_run_log($1, $2, 'warning', 'reconcile', $3, $4::jsonb)`,
        [
          schedule.workspace_id,
          run.id,
          'Stale running trigger occurrence reconciled by the sweep.',
          JSON.stringify({ reason: 'stale_run_reconciled' }),
        ],
      )
      .catch(() => {})
    await conn.query(
      `UPDATE api.pipeline_runs SET
         status = 'failed',
         error_code = 'stale_run_reconciled',
         error_message = 'run exceeded the staleness threshold and was reconciled',
         finished_at = clock_timestamp()
       WHERE id = $1`,
      [run.id],
    )
  }

  return rows.map((r) => ({
    id: r.id,
    trigger_occurrence_id: r.trigger_occurrence_id,
    definition_version_id: r.definition_version_id,
    input_versions: r.input_versions,
    parameters: r.parameters,
  }))
}

async function setScheduleClaims(
  conn: SchedulerConnection,
  schedule: ScheduleRow,
): Promise<void> {
  await conn.query(`SELECT set_config('request.jwt.claims', $1, true)`, [
    JSON.stringify({
      role: 'authenticated',
      sub: schedule.created_by_user_id ?? 'system',
      workspace_id: schedule.workspace_id,
    }),
  ])
}

async function advanceEventCursor(
  conn: SchedulerConnection,
  scheduleId: string,
  sequence: string,
): Promise<void> {
  await conn.query(
    `UPDATE api.pipeline_schedules
        SET last_evaluated_sequence = $2, last_evaluated_at = now(),
            last_run_at = now(), updated_at = now()
      WHERE id = $1`,
    [scheduleId, Number(sequence)],
  )
}

async function recordTriggerFailure(
  conn: SchedulerConnection,
  schedule: ScheduleRow,
  occurrenceId: string,
  eventId: string | null,
  errorCode: string,
  errorMessage: string,
): Promise<boolean> {
  const { rows } = await conn.query<{ attempt: number; status: string }>(
    `SELECT attempt, status FROM api.pipeline_trigger_failures
      WHERE workspace_id = $1 AND trigger_occurrence_id = $2 FOR UPDATE`,
    [schedule.workspace_id, occurrenceId],
  )

  const existing = rows.at(0)
  const attempt = existing ? existing.attempt + 1 : 1

  if (attempt >= EVENT_RETRY_BUDGET) {
    await conn.query(
      `INSERT INTO api.pipeline_trigger_failures(
         workspace_id, schedule_id, trigger_occurrence_id, event_id,
         error_code, error_message, attempt, status
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'abandoned')
       ON CONFLICT (workspace_id, trigger_occurrence_id) DO UPDATE SET
         attempt = EXCLUDED.attempt, status = 'abandoned',
         error_code = EXCLUDED.error_code, error_message = EXCLUDED.error_message,
         updated_at = now()`,
      [
        schedule.workspace_id,
        schedule.id,
        occurrenceId,
        eventId,
        errorCode,
        errorMessage,
        attempt,
      ],
    )

    return true
  }

  await conn.query(
    `INSERT INTO api.pipeline_trigger_failures(
       workspace_id, schedule_id, trigger_occurrence_id, event_id,
       error_code, error_message, attempt, status
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending')
     ON CONFLICT (workspace_id, trigger_occurrence_id) DO UPDATE SET
       attempt = EXCLUDED.attempt, error_code = EXCLUDED.error_code,
       error_message = EXCLUDED.error_message, updated_at = now()`,
    [
      schedule.workspace_id,
      schedule.id,
      occurrenceId,
      eventId,
      errorCode,
      errorMessage,
      attempt,
    ],
  )

  return false
}

async function clearTriggerFailure(
  conn: SchedulerConnection,
  workspaceId: string,
  occurrenceId: string,
): Promise<void> {
  await conn.query(
    `DELETE FROM api.pipeline_trigger_failures
      WHERE workspace_id = $1 AND trigger_occurrence_id = $2`,
    [workspaceId, occurrenceId],
  )
}

const pipelineInputName = z.looseObject({ name: z.string() })

async function firstInputName(
  definitionId: string,
  conn: SchedulerConnection,
): Promise<string | null> {
  const { rows } = await conn.query<{ configuration: SchedulerJsonObject }>(
    `SELECT configuration FROM api.pipeline_definition_versions
      WHERE definition_id = $1 AND lifecycle = 'published'
      ORDER BY version DESC LIMIT 1`,
    [definitionId],
  )

  const config = rows.at(0)?.configuration

  if (!config || !Array.isArray(config.inputs) || config.inputs.length === 0) {
    return null
  }

  return pipelineInputName.safeParse(config.inputs[0]).data?.name ?? null
}

async function resolveLatestPublishedVersion(
  conn: SchedulerConnection,
  definitionId: string,
): Promise<string | null> {
  const { rows } = await conn.query<{ id: string }>(
    `SELECT id FROM api.pipeline_definition_versions
      WHERE definition_id = $1 AND lifecycle = 'published'
      ORDER BY version DESC LIMIT 1`,
    [definitionId],
  )

  return rows.at(0)?.id ?? null
}

async function startScheduledRun(
  conn: SchedulerConnection,
  schedule: ScheduleRow,
  versionId: string,
  inputVersions?: Record<string, string>,
  parameters?: SchedulerJsonObject,
  triggerKind: 'scheduled' | 'event' = 'scheduled',
  occurrenceId?: string,
  retryOfRunId?: string | null,
  failure?: StartFailure,
): Promise<string | null> {
  const creator = schedule.created_by_user_id ?? 'system'
  await conn.query(`SELECT set_config('request.jwt.claims', $1, true)`, [
    JSON.stringify({
      role: 'authenticated',
      sub: creator,
      workspace_id: schedule.workspace_id,
    }),
  ])

  try {
    await conn.query('SAVEPOINT sb_schedule_start')

    const { rows } = await conn.query<{ id: string }>(
      `SELECT (api.start_pipeline_run(
         $1, $2, $3, $4::jsonb, $5::jsonb, $6, $7, $8
       )).id AS id`,
      [
        schedule.workspace_id,
        versionId,
        triggerKind,
        JSON.stringify(parameters ?? {}),
        JSON.stringify(inputVersions ?? {}),
        retryOfRunId ?? null,
        occurrenceId ?? null,
        schedule.id,
      ],
    )

    await conn.query('RELEASE SAVEPOINT sb_schedule_start')

    return rows.at(0)?.id ?? null
  } catch (error) {
    await conn.query('ROLLBACK TO SAVEPOINT sb_schedule_start').catch(() => {})

    if (failure) {
      failure.message = `The run could not be started: ${
        error instanceof Error ? error.message : 'the database refused it'
      }`
    }

    return null
  }
}

async function describeEvent(
  conn: SchedulerConnection,
  schedule: ScheduleRow,
  event: ChangeEventRow,
  joined: ChangeEventRow[],
  triggerEvent: string,
): Promise<{ label: string; newRows: number | null }> {
  if (triggerEvent !== 'dataset.versioned') {
    return { label: triggerEvent, newRows: null }
  }

  const { rows } = await conn.query<{
    label: string
    dataset: string | null
    new_rows: number
    joined_rows: number
  }>(
    `SELECT v.label, d.display_id AS dataset,
            internal.dataset_version_new_rows(v.id) AS new_rows,
            COALESCE((
              SELECT sum(internal.dataset_version_new_rows(j.entity_uuid))
                FROM api.change_events j
               WHERE j.id = ANY($3::uuid[])), 0)::integer AS joined_rows
       FROM api.dataset_versions v
       JOIN api.datasets d ON d.id = v.dataset_id
      WHERE v.id = $1 AND v.workspace_id = $2`,
    [event.entity_uuid, schedule.workspace_id, joined.map((e) => e.id)],
  )

  const row = rows.at(0)

  if (!row) return { label: triggerEvent, newRows: null }

  const label = `${row.dataset ?? 'Dataset'} ${row.label}`
  const total = row.new_rows + row.joined_rows

  return { label, newRows: total }
}

function startedMessage(
  rulesSet: boolean,
  waitMinutes: number,
  joined: number,
): string {
  if (joined > 0)
    return `Waited ${waitMinutes} min and took ${joined} earlier ${joined === 1 ? 'snapshot' : 'snapshots'} with it.`

  return rulesSet ? 'All conditions were true.' : 'Started when this arrived.'
}

async function noteBatched(
  conn: SchedulerConnection,
  schedule: ScheduleRow,
  events: ChangeEventRow[],
  triggerEvent: string,
): Promise<void> {
  for (const event of events) {
    const occurrenceId = eventOccurrenceId(event.id, schedule.id)

    const { rows } = await conn.query<{ found: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM api.pipeline_schedule_activity
          WHERE schedule_id = $1 AND occurrence_id = $2) AS found`,
      [schedule.id, occurrenceId],
    )

    if (rows.at(0)?.found) continue

    const heard = await describeEvent(conn, schedule, event, [], triggerEvent)

    await recordActivity(
      conn,
      schedule,
      'batched',
      occurrenceId,
      'Waiting for more, so it joins the next run.',
      { newRows: heard.newRows },
      { label: heard.label },
    )
  }
}

async function settleBatched(
  conn: SchedulerConnection,
  schedule: ScheduleRow,
  events: ChangeEventRow[],
  kind: ActivityKind,
  message: string,
): Promise<void> {
  if (events.length === 0) return

  await conn.query(
    `UPDATE api.pipeline_schedule_activity
        SET kind = $2, message = $3, occurred_at = now()
      WHERE occurrence_id = ANY($1::text[]) AND kind = 'batched'`,
    [events.map((e) => eventOccurrenceId(e.id, schedule.id)), kind, message],
  )
}

type ActivityKind =
  | 'started'
  | 'batched'
  | 'skipped_condition'
  | 'skipped_missed'
  | 'skipped_unchanged'
  | 'skipped_overlap'
  | 'skipped_no_version'
  | 'input_unresolved'
  | 'start_failed'

const COLLAPSING_ACTIVITY: readonly ActivityKind[] = [
  'skipped_unchanged',
  'skipped_overlap',
  'skipped_no_version',
  'input_unresolved',
]

async function recordActivity(
  conn: SchedulerConnection,
  schedule: ScheduleRow,
  kind: ActivityKind,
  occurrenceId: string | null,
  message: string,
  detail: SchedulerJsonObject = {},
  extra: ActivityExtra = {},
): Promise<void> {
  if (COLLAPSING_ACTIVITY.includes(kind)) {
    const { rows } = await conn.query<{
      id: string
      kind: string
      occurred_at: string
      detail: { count?: number }
    }>(
      `SELECT id, kind, occurred_at, detail
         FROM api.pipeline_schedule_activity
        WHERE schedule_id = $1
        ORDER BY occurred_at DESC LIMIT 1`,
      [schedule.id],
    )

    const last = rows.at(0)

    if (
      last &&
      last.kind === kind &&
      (!schedule.last_run_at ||
        new Date(schedule.last_run_at) < new Date(last.occurred_at))
    ) {
      await conn.query(
        `UPDATE api.pipeline_schedule_activity
            SET occurred_at = now(), message = $2, occurrence_id = $3,
                detail = $4::jsonb
          WHERE id = $1`,
        [
          last.id,
          message,
          occurrenceId,
          JSON.stringify({ ...detail, count: (last.detail.count ?? 1) + 1 }),
        ],
      )

      return
    }
  }

  await conn.query(
    `INSERT INTO api.pipeline_schedule_activity(
       workspace_id, schedule_id, definition_id, kind, occurrence_id, message,
       detail, source, label, run_id
     ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10)`,
    [
      schedule.workspace_id,
      schedule.id,
      schedule.definition_id,
      kind,
      occurrenceId,
      message,
      JSON.stringify({ ...detail, count: 1 }),
      schedule.kind === 'event' ? 'event' : 'schedule',
      extra.label ?? null,
      extra.runId ?? null,
    ],
  )
}

interface ActivityExtra {
  label?: string
  runId?: string
}

function countMissedTicks(schedule: ScheduleRow, now: Date): number {
  if (schedule.kind === 'event' || !schedule.next_run_at) return 1
  let cursor = new Date(schedule.next_run_at)
  let missed = 0

  while (cursor.getTime() <= now.getTime() && missed < 1000) {
    missed += 1
    // SAFETY: `nextRunAt` validates the stored spec with `validateScheduleSpec` and returns null for an invalid one; this is the only way an unvalidated row enters the timing helper.
    const next = nextRunAt(schedule.kind, schedule.spec as never, cursor)

    if (!next) break
    cursor = next
  }

  return Math.max(missed, 1)
}

async function hasFreshRunningRun(
  conn: SchedulerConnection,
  scheduleId: string,
  ignoreRunIds: string[],
): Promise<boolean> {
  const { rows } = await conn.query<{ found: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM api.pipeline_runs
        WHERE schedule_id = $1 AND status IN ('running', 'waiting')
          AND NOT (id = ANY($3::uuid[]))
          AND (started_at >= clock_timestamp() - ($2 || ' seconds')::interval
               OR internal.pipeline_run_job_is_live(id))
     ) AS found`,
    [scheduleId, STALE_THRESHOLD_SECONDS, ignoreRunIds],
  )

  return rows.at(0)?.found === true
}

async function latestDatasetVersion(
  conn: SchedulerConnection,
  workspaceId: string,
  datasetId: string,
): Promise<string | null> {
  const { rows } = await conn.query<{ id: string }>(
    `SELECT id FROM api.dataset_versions
      WHERE workspace_id = $1 AND dataset_id = $2
      ORDER BY created_at DESC, id DESC LIMIT 1`,
    [workspaceId, datasetId],
  )

  return rows.at(0)?.id ?? null
}

interface ResolvedInputs {
  versions: Record<string, string>

  watermarks: Record<string, string>

  skip?: { kind: ActivityKind; message: string }
}

async function resolveScheduleInputs(
  conn: SchedulerConnection,
  schedule: ScheduleRow,
  spec: ScheduleSpecCommon,
  bound: { name: string; versionId: string } | null = null,
): Promise<ResolvedInputs> {
  const versions: Record<string, string> = {}
  const watermarks: Record<string, string> = {}
  const known = schedule.input_watermarks ?? {}
  let incremental = 0
  let changed = 0

  for (const [name, binding] of Object.entries(specBindings(spec))) {
    if (bound && name === bound.name) continue

    if (binding.mode === 'pinned') {
      versions[name] = binding.versionId
      continue
    }

    const latest = await latestDatasetVersion(
      conn,
      schedule.workspace_id,
      binding.datasetId,
    )

    if (!latest) {
      return {
        versions,
        watermarks,
        skip: {
          kind: 'input_unresolved',
          message: `Input ${name} has no Dataset Version to read yet.`,
        },
      }
    }

    versions[name] = latest

    if (binding.mode === 'incremental') {
      incremental += 1

      if (known[name] !== latest) {
        changed += 1
        watermarks[name] = latest
      }
    }
  }

  if (incremental > 0 && changed === 0) {
    return {
      versions,
      watermarks,
      skip: {
        kind: 'skipped_unchanged',
        message:
          'No new Dataset Version since the last run, so nothing was run.',
      },
    }
  }

  if (bound) versions[bound.name] = bound.versionId

  return { versions, watermarks }
}

let sweepTimer: ReturnType<typeof setInterval> | null = null
const startedGlobalKey = '__sheetbasePipelineSchedulerStarted'

interface SchedulerGlobal {
  [startedGlobalKey]?: boolean
}

function schedulerGlobal(): SchedulerGlobal & typeof globalThis {
  return globalThis
}

export interface PipelineSchedulerPhase {
  name: string
  run: () => Promise<void>
}

/**
 * Builds one scheduler tick that runs every phase in order, isolates a
 * failing phase so the rest still run, and skips a tick that would overlap
 * one still in flight.
 */
async function runSchedulerPhase(phase: PipelineSchedulerPhase) {
  try {
    await phase.run()
  } catch (error) {
    logger.warn('pipeline scheduler phase failed', {
      phase: phase.name,
      error: error instanceof Error ? error.message : String(error),
    })
  }
}

export function createPipelineSchedulerTick(
  phases: readonly PipelineSchedulerPhase[],
): () => Promise<void> {
  let running = false

  return async () => {
    if (running) return

    running = true

    try {
      await phases.reduce(
        (previous, phase) => previous.then(() => runSchedulerPhase(phase)),
        Promise.resolve(),
      )
    } finally {
      running = false
    }
  }
}

export function startPipelineScheduler(): void {
  if (typeof window !== 'undefined') return

  if (
    process.env.NODE_ENV === 'test' ||
    process.env.VITEST === 'true' ||
    process.env.SHEETBASE_SCHEDULER_ENABLED === 'false'
  ) {
    return
  }

  const g = schedulerGlobal()

  if (g[startedGlobalKey]) return
  g[startedGlobalKey] = true

  const deps: PipelineSchedulerDeps = {
    connect: defaultConnect,
    run: async (_actor, runId) => {
      const conn = await defaultConnect()

      try {
        await enqueuePipelineRun(conn, runId)
      } finally {
        await conn.end().catch(() => {})
      }

      wakePipelineWorker()
    },
  }

  const sweepDeps = {
    getSession: async () => {
      throw new Error('A pipeline sweep must not require a human session.')
    },
    connect: defaultConnect,
  }

  const tick = createPipelineSchedulerTick([
    {
      name: 'sweepPipelines',
      run: async () => void (await sweepPipelines(deps)),
    },
    {
      name: 'expirePipelinePrompts',
      run: async () => void (await expirePipelinePrompts(sweepDeps)),
    },
    {
      name: 'wakeRemoteJobRuns',
      run: async () =>
        void (await wakeRemoteJobRuns(
          defaultConnect,
          (await import('./pipeline-hpc-deps.server')).realRemoteJobDeps,
        )),
    },
    {
      name: 'releaseSettledRunArtefacts',
      run: async () => void (await releaseSettledRunArtefacts(sweepDeps)),
    },
  ])

  const first = setTimeout(() => void tick(), 5_000)
  first.unref()
  sweepTimer = setInterval(() => void tick(), SWEEP_INTERVAL_MS)
  sweepTimer.unref()
}

async function defaultConnect(): Promise<SchedulerConnection> {
  const client = new PooledClient({ connectionString: env.DATABASE_URL })
  await client.connect()

  return {
    query: async (text, values = []) => client.query(text, values),
    begin: () => client.query('BEGIN').then(() => undefined),
    commit: () => client.query('COMMIT').then(() => undefined),
    rollback: () => client.query('ROLLBACK').then(() => undefined),
    end: () => client.end(),
  }
}

function nextDue(
  schedule: Pick<ScheduleRow, 'kind' | 'spec'>,
  now: Date,
): string | null {
  if (schedule.kind === 'event') return null

  return (
    // SAFETY: `nextRunAt` validates the stored spec with `validateScheduleSpec` and returns null for an invalid one; this is the only way an unvalidated row enters the timing helper.
    nextRunAt(schedule.kind, schedule.spec as never, now)?.toISOString() ?? null
  )
}

function skipDetail(
  going: { id: string } | null,
  verdict: StartVerdict,
  newRows: number,
) {
  return Object.fromEntries([
    ['newRows', newRows],
    ...(going ? [['blockingRunId', going.id]] : []),
    ...(verdict.pass ? [] : [['condition', verdict.condition]]),
  ])
}
