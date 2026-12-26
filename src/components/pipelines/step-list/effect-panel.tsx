import { z } from 'zod'

import { t } from '#/copy'
import { RunPromptPanel } from '#/components/pipelines/run-prompt'
import { Card } from '#/components/ui/card'
import { DescriptionList } from '#/components/ui/layout'
import { SectionHeading } from '#/components/ui/section-heading'
import { TableBox } from '#/components/ui/table'
import type {
  PipelineActionStep,
  PipelineAskStep,
  PipelineConfig,
  PipelineNotifyStep,
} from '#/lib/pipelines/config'
import type { ResultPreview } from '#/lib/pipelines/result-preview'
import { pipelineJsonObjectSchema } from '#/lib/pipelines/types'
import { actionLabel, argumentLabel } from './kinds'
import type { EffectStep } from './kinds'
import { StepRows } from './step-rows'

/** Rows shown in what a step would ask or do; the rest are counted. */
const SHOWN = 5

/**
 * What a step does when it makes no rows of its own: the question as the asked
 * person gets it, the changes an action would make, or the message it sends.
 * Drawn from the draft and the rows that reach the step; nothing is done.
 */
export function EffectPanel({
  step,
  rows,
  output,
  members,
  destination,
}: {
  step: EffectStep
  /** The rows that reach the step, when they are known. */
  rows: ResultPreview | undefined
  output: PipelineConfig['output']
  members: Record<string, string>
  destination: string | undefined
}) {
  if (step.kind === 'ask')
    return <Question step={step} rows={rows} members={members} />

  if (step.kind === 'action') return <Changes step={step} rows={rows} />

  return (
    <Message
      step={step}
      rows={rows}
      output={output}
      destination={destination}
    />
  )
}

function Question({
  step,
  rows,
  members,
}: {
  step: PipelineAskStep
  rows: ResultPreview | undefined
  members: Record<string, string>
}) {
  const proposal = (rows?.rows ?? [])
    .slice(0, SHOWN)
    .map((row) =>
      Object.fromEntries(
        (rows?.columns ?? []).map((column, index) => [column, row[index]]),
      ),
    )

  return (
    <div inert className="max-w-[860px]">
      <RunPromptPanel
        canAnswer
        nameOf={(id) => members[id] ?? id}
        prompt={{
          id: 'preview',
          workspace_id: '',
          run_id: '',
          step_id: step.name,
          form_schema: pipelineJsonObjectSchema.parse({
            title: step.ask.question?.trim() || null,
            fields: step.ask.fields,
            proposal: { step: step.name, rows: proposal },
          }),
          asked_user_ids: step.ask.askedUserIds,
          answer: null,
          answered_by_user_id: null,
          answered_at: null,
          expires_at: null,
          created_at: '',
        }}
      />
    </div>
  )
}

const plainSchema = z.union([z.string(), z.number(), z.boolean()]).nullable()

const referenceSchema = z.object({ $ref: z.string() })

/** The value an argument would get, reading a row where it names one. */
function argumentValue(
  raw: z.core.util.JSONType | undefined,
  columns: readonly string[],
  row: ResultPreview['rows'][number] | undefined,
): string | number | boolean | null {
  const plain = plainSchema.safeParse(raw ?? null)

  if (plain.success) return plain.data

  const reference = referenceSchema.safeParse(raw)

  if (reference.success) {
    const { $ref: ref } = reference.data
    const column = ref.startsWith('row.') ? ref.slice(4) : null

    return column === null
      ? t('data.stepList.valueFromRun')
      : (row?.[columns.indexOf(column)] ?? null)
  }

  return JSON.stringify(raw)
}

function Changes({
  step,
  rows,
}: {
  step: PipelineActionStep
  rows: ResultPreview | undefined
}) {
  const { action } = step

  if (!action.operation) return null
  const names = Object.keys(action.arguments)
  const each = Boolean(action.forEach)
  const reaching = each ? (rows?.rows ?? []) : [undefined]
  const count = each ? rows?.rowCount : 1

  const changes: ResultPreview = {
    columns: names.map(argumentLabel),
    rows: reaching.map((row) =>
      names.map((name) =>
        argumentValue(action.arguments[name], rows?.columns ?? [], row),
      ),
    ),
    rowCount: count ?? 0,
    truncated: false,
  }

  return (
    <div className="flex max-w-[860px] flex-col gap-2">
      <SectionHeading level="small">
        {t('data.stepList.changesTitle', {
          action: actionLabel(action.operation),
          count: count ?? 0,
        })}
      </SectionHeading>
      {changes.rows.length && names.length ? (
        <TableBox>
          <StepRows preview={changes} />
        </TableBox>
      ) : null}
      <p className="m-0 text-label text-fg-muted">
        {action.mode === 'propose'
          ? t('data.stepList.changesProposed')
          : t('data.stepList.changesDone')}
      </p>
    </div>
  )
}

function Message({
  step,
  rows,
  output,
  destination,
}: {
  step: PipelineNotifyStep
  rows: ResultPreview | undefined
  output: PipelineConfig['output']
  destination: string | undefined
}) {
  if (!step.notify.subscriptionId) return null

  return (
    <Card className="flex max-w-[520px] flex-col gap-2">
      <SectionHeading level="small">
        {t('data.stepList.messageTitle')}
      </SectionHeading>
      <DescriptionList
        labelWidth={64}
        items={[
          [
            t('data.stepList.messageTo'),
            destination ?? t('data.stepList.chooseDestination'),
          ],
          [
            t('data.stepList.messageRows'),
            rows
              ? rows.rowCount.toLocaleString()
              : t('data.stepList.valueFromRun'),
          ],
          ...(output.mode === 'none'
            ? []
            : [
                [
                  t('data.stepList.messageOutput'),
                  output.datasetLabel,
                ] satisfies [React.ReactNode, React.ReactNode],
              ]),
        ]}
      />
    </Card>
  )
}
