import { useEffect, useRef, useState } from 'react'

import { Card } from '#/components/ui/card'
import { t } from '#/copy'
import { useAutoSave } from '#/components/settings/use-autosave'
import { ScheduleDialog } from '#/components/pipelines/schedule-dialog'
import { ScheduleHistoryDialog } from '#/components/pipelines/schedule-history'
import type { declaredRunInputs } from '#/components/pipelines/pipelines-data'
import type { StartRules } from '#/lib/pipelines/start-rules'
import { scheduleSpecLabel } from '#/routes/pipelines/-schedule-labels'
import type { PipelineScheduleWire } from '#/lib/pipelines/types'

import type { RuleForm } from './composer-model'
import { ConditionsGroup } from './conditions-group'
import { StartsGroup } from './starts-group'
import { useDatasetNameMap, useSetStartRules } from './starts-data'
import { ThenGroup } from './then-group'

export function StartsComposer({
  pipelineId,
  workspaceId,
  schedules,
  declared,
  form,
  rules,
  skips,
}: {
  pipelineId: string
  workspaceId: string
  schedules: PipelineScheduleWire[]
  declared: ReturnType<typeof declaredRunInputs>
  form: RuleForm

  rules: StartRules
  /** Whether a start is skipped while a run is going. */
  skips: boolean
}) {
  const save = useSetStartRules(workspaceId, pipelineId)
  const [editing, setEditing] = useState<PipelineScheduleWire | null>(null)
  const [adding, setAdding] = useState(false)
  const [history, setHistory] = useState<PipelineScheduleWire | null>(null)
  const datasetNames = useDatasetNameMap()

  const {
    draft,
    setDraft,
    rowsText,
    setRowsText,
    waitText,
    setWaitText,
    rowsValue,
    effective,
    problems,
    hasProblem,
    restore,
  } = form

  const [stored, setStored] = useState(rules)
  const serverRules = JSON.stringify(rules)

  const latest = useRef({ effective, stored, rules, restore })

  useEffect(() => {
    latest.current = { effective, stored, rules, restore }
  })

  useEffect(() => {
    const { effective: shown, stored: before, rules: server } = latest.current

    // Someone else changed the rules (an agent, another pane): show them,
    // unless this person has edits that haven't saved yet.
    if (JSON.stringify(shown) === JSON.stringify(before))
      latest.current.restore(server)

    setStored(server)
  }, [serverRules])

  useAutoSave({
    draft: effective,
    saved: stored,
    equal: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    valid: !hasProblem,
    save: async (next) => {
      await save.mutateAsync(next)
      setStored(next)
    },
    restore,
    message: t('features.pipelineStarts.composer.saved'),
  })

  return (
    <>
      <div className="flex flex-col gap-3">
        <Card padding="none">
          <StartsGroup
            pipelineId={pipelineId}
            workspaceId={workspaceId}
            schedules={schedules}
            inputNames={declared.inputs.map((input) => input.name)}
            onAdd={() => setAdding(true)}
            onEdit={setEditing}
            onHistory={setHistory}
          />
          <ConditionsGroup
            draft={draft}
            setDraft={setDraft}
            problems={problems}
            rowsText={rowsText}
            setRowsText={setRowsText}
            rowsValue={rowsValue}
          />
          <ThenGroup
            draft={draft}
            setDraft={setDraft}
            problems={problems}
            waitText={waitText}
            setWaitText={setWaitText}
            skips={skips}
          />
        </Card>
      </div>

      <ScheduleDialog
        open={adding}
        onOpenChange={setAdding}
        definitionId={pipelineId}
        workspaceId={workspaceId}
        inputs={declared.inputs}
        parameters={declared.parameters}
      />
      {editing ? (
        <ScheduleDialog
          open
          onOpenChange={(open) => {
            if (!open) setEditing(null)
          }}
          schedule={editing}
          definitionId={pipelineId}
          workspaceId={workspaceId}
          inputs={declared.inputs}
          parameters={declared.parameters}
        />
      ) : null}
      {history ? (
        <ScheduleHistoryDialog
          open
          onOpenChange={(open) => {
            if (!open) setHistory(null)
          }}
          schedule={history}
          title={scheduleSpecLabel(history.kind, history.spec, datasetNames)}
        />
      ) : null}
    </>
  )
}
