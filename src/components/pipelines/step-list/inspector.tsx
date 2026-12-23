import { ChoiceCheckbox } from '#/components/ui/choice'
import { useState } from 'react'

import { t } from '#/copy'
import {
  BoardButton,
  BoardIo,
  BoardTextarea,
} from '#/features/pipelines/board/board'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
} from '#/components/ui/dialog'
import {
  DescriptionList,
  Inspector,
  InspectorSection,
} from '#/components/ui/layout'
import { Icon } from '#/components/icons'
import { TrialPanel } from '#/components/pipelines/trial-panel'
import { formatNotebookDateTime } from '#/lib/notebook-data'
import { isNoCodeKind } from '#/lib/pipelines/no-code/forms'
import {
  noCodeColumnsUsed,
  noCodeColumnsWritten,
} from '#/lib/pipelines/no-code/summary'
import type { PipelineStep } from '#/lib/pipelines/config'
import { isDataStep, previousDataStep } from '#/lib/pipelines/step-list'
import { formatLimit } from '#/lib/pipelines/remote/settings'
import { MAX_EXECUTION_SECONDS } from '#/lib/pipelines/statement'
import { KIND_META, kindLabel } from './kinds'
import { usePipelineEditor } from './use-pipeline-editor'
import { Field } from '#/components/ui/input'
import { Notice } from '#/components/ui/alert'
import { SectionHeading } from '#/components/ui/section-heading'

const MODE_LABEL: Record<PipelineStep['kind'], string> = {
  filter: t('data.stepList.modeForm'),
  join: t('data.stepList.modeForm'),
  calculate: t('data.stepList.modeForm'),
  check_ranges: t('data.stepList.modeForm'),
  flag: t('data.stepList.modeForm'),
  sql: t('data.stepList.modeSql'),
  python: t('data.stepList.modePython'),
  plugin: t('data.stepList.modePlugin'),
  remote_job: t('features.pipelineRemote.kinds.remoteJobNote'),
  lakehouse: t('features.pipelineRemote.kinds.lakehouseNote'),
  web_call: t('features.pipelineConnections.kind.label'),
  ask: t('data.stepList.modeAsk'),
  action: t('data.stepList.modeAction'),
  notify: t('data.stepList.modeNotify'),
}

export function StepInspector() {
  const editor = usePipelineEditor()
  const { config, selected } = editor

  if (!config) return null

  const index =
    selected?.startsWith('step:') === true
      ? config.steps.findIndex((s) => `step:${s.name}` === selected)
      : -1

  const step = index >= 0 ? config.steps[index] : undefined

  return (
    <Inspector
      label={t('data.stepList.inspectorLabel')}
      width={300}
      className="pb-scope gap-5"
    >
      {step ? <SelectedStep step={step} index={index} /> : null}
      <TryResult />
      <DraftSection />
    </Inspector>
  )
}

function SelectedStep({ step, index }: { step: PipelineStep; index: number }) {
  const editor = usePipelineEditor()
  const { config, setConfig } = editor

  if (!config) return null
  const before = previousDataStep(config.steps, index)
  const data = isDataStep(step)
  const trial = editor.facts.trial
  const run = editor.facts.run

  const rowsIn = before
    ? (trial[before.name] ?? run[before.name])?.rows
    : undefined

  const rowsOut = (trial[step.name] ?? run[step.name])?.rows

  const columnsBefore = before
    ? (trial[before.name] ?? run[before.name])?.columns
    : undefined

  const used =
    isNoCodeKind(step.kind) && 'form' in step
      ? noCodeColumnsUsed(step.kind, step.form)
      : []

  const written =
    isNoCodeKind(step.kind) && 'form' in step
      ? noCodeColumnsWritten(step.kind, step.form)
      : []

  const next = config.steps.slice(index + 1).find((s) => isDataStep(s))

  return (
    <>
      <InspectorSection>
        <div className="mb-2.5 flex items-center gap-2">
          <span className="kind">{kindLabel(step)}</span>
          <SectionHeading as="h3" level="small" className="flex-1 truncate">
            {t('data.stepList.inspectorTitle', {
              n: index + 1,
              name: step.name,
            })}
          </SectionHeading>
        </div>
        <DescriptionList
          labelWidth={76}
          className="gap-x-2 [&_dd]:font-normal"
          items={[
            [t('data.stepList.settingMode'), MODE_LABEL[step.kind]],
            [t('data.stepList.settingIfFails'), t('data.stepList.ifFailsStop')],
            ...(data
              ? [
                  [
                    t('data.stepList.settingTimeLimit'),
                    <span key="limit" className="num">
                      {step.kind === 'remote_job'
                        ? formatLimit(step.remoteJob.limitMinutes)
                        : t('data.stepList.seconds', {
                            count: MAX_EXECUTION_SECONDS,
                          })}
                    </span>,
                  ] satisfies [React.ReactNode, React.ReactNode],
                ]
              : []),
          ]}
        />
        {data ? (
          <ChoiceCheckbox
            variant="plain"
            className="mt-3"
            title={t('data.stepList.onlyIfRows')}
            checked={Boolean(step.onlyIfRows)}
            onCheckedChange={(nextChecked) => {
              const on = nextChecked

              setConfig((c) => ({
                ...c,
                steps: c.steps.map((s, i) => {
                  if (i !== index || !isDataStep(s)) return s

                  if (on) return { ...s, onlyIfRows: true }
                  const { onlyIfRows: _o, ...rest } = s

                  return rest
                }),
              }))
            }}
          >
            {t('data.stepList.onlyIfRowsHint')}
          </ChoiceCheckbox>
        ) : null}
      </InspectorSection>

      {data ? (
        <StepReadsWrites
          before={before}
          used={used}
          written={written}
          rowsIn={rowsIn}
          rowsOut={rowsOut}
          columnsBefore={columnsBefore}
          next={next}
        />
      ) : null}

      <InspectorSection title={t('data.stepList.temporaryOrKept')}>
        <div className="mb-2 flex items-center gap-2 text-label">
          <span className="tmp">
            <Icon name="clock" size={11} />
            {t('data.stepList.temporary')}
          </span>
          <span className="muted">{t('data.stepList.deletedWhenRunEnds')}</span>
        </div>
        <p className="m-0 text-label text-fg-muted">
          {t('data.stepList.onlyOutputKept')}
        </p>
      </InspectorSection>
    </>
  )
}

function StepReadsWrites({
  before,
  used,
  written,
  rowsIn,
  rowsOut,
  columnsBefore,
  next,
}: {
  before: PipelineStep | undefined
  used: readonly string[]
  written: readonly string[]
  rowsIn: number | undefined
  rowsOut: number | undefined
  columnsBefore: readonly string[] | undefined
  next: PipelineStep | undefined
}) {
  return (
    <InspectorSection title={t('data.stepList.readsAndWrites')}>
      <BoardIo
        rows={[
          {
            label: t('data.stepList.ioReads'),
            value: before ? (
              <>
                <span className="ref mono text-caption">previous</span>{' '}
                {t('data.stepList.ioPrevious', { name: before.name })}
              </>
            ) : (
              t('data.stepList.ioInputs')
            ),
            count:
              rowsIn === undefined
                ? undefined
                : t('data.stepList.rowCount', { count: rowsIn }),
          },
          ...(used.length
            ? [
                {
                  label: t('data.stepList.ioUses'),
                  value: (
                    <span className="mono text-caption">{used.join(', ')}</span>
                  ),
                  count: columnsBefore
                    ? t('data.stepList.ioOf', {
                        used: used.length,
                        all: columnsBefore.length,
                      })
                    : undefined,
                },
              ]
            : []),
          {
            label: t('data.stepList.ioWrites'),
            mine: true,
            value: written.length
              ? t('data.stepList.ioNewColumns', {
                  names: written.join(', '),
                })
              : t('data.stepList.ioRowsOnly'),
            count:
              rowsOut === undefined
                ? undefined
                : t('data.stepList.rowCount', { count: rowsOut }),
          },
          {
            label: t('data.stepList.ioNext'),
            value: next
              ? t('data.stepList.ioNextStep', {
                  name: next.name,
                  kind: KIND_META[next.kind].label,
                })
              : t('data.stepList.ioOutput'),
          },
        ]}
      />
    </InspectorSection>
  )
}

function TryResult() {
  const editor = usePipelineEditor()
  const [open, setOpen] = useState(false)
  const result = editor.trialResult

  if (!result) {
    return null
  }

  const { report } = result
  const stale = result.ranWith !== editor.configKey

  return (
    <InspectorSection title={t('data.stepList.tryResult')}>
      {report.ok ? (
        <p className="m-0 text-label leading-[18px]">
          {report.stoppedAt
            ? t('data.stepList.tryStopped', { step: report.stoppedAt.step })
            : t('data.stepList.tryOk', {
                rows: report.preview.rowCount,
                seconds: (report.durationMs / 1000).toFixed(1),
              })}
        </p>
      ) : (
        <Notice tone="bad">{report.errorMessage}</Notice>
      )}
      {stale ? (
        <p className="m-0 mt-1 text-label text-warn-text">
          {t('data.trialPanel.changedDraftAfterRan')}
        </p>
      ) : null}
      <div className="mt-2 flex gap-1.5">
        <BoardButton size="sm" onClick={() => setOpen(true)}>
          {t('data.stepList.showRows')}
        </BoardButton>
        <BoardButton
          size="sm"
          icon="play"
          disabled={editor.tryDraft.isPending || !editor.canSave}
          onClick={() =>
            editor.trialDetails
              ? editor.tryDraft.mutate(editor.trialDetails)
              : editor.startTrial()
          }
        >
          {stale
            ? t('data.trialPanel.tryNewDraft')
            : t('common.actions.tryAgain')}
        </BoardButton>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader title={t('data.trialPanel.ariaTryDraftResult')} />
          <DialogBody>
            <TrialPanel
              result={report}
              stale={stale}
              onTryAgain={() => {
                setOpen(false)

                if (editor.trialDetails)
                  editor.tryDraft.mutate(editor.trialDetails)
                else editor.startTrial()
              }}
            />
          </DialogBody>
        </DialogContent>
      </Dialog>
    </InspectorSection>
  )
}

function DraftSection() {
  const editor = usePipelineEditor()
  const { config, draft, current } = editor

  if (!config) return null

  const aboutPipeline = editor.errors.filter(
    (error) => !error.field.startsWith('steps['),
  )

  return (
    <InspectorSection
      title={
        draft || editor.dirty || current?.lifecycle !== 'published'
          ? t('data.stepList.draftSection')
          : t('data.stepList.pipelineSection')
      }
    >
      {/* With no draft and nothing changed there is nothing to say about
          one: the header already names the published version. */}
      {draft || editor.dirty || current?.lifecycle !== 'published' ? (
        <p className="m-0 text-label leading-[18px]">
          {draft
            ? `${t('data.stepList.draftSaved', {
                version: draft.version,
                when: formatNotebookDateTime(draft.updated_at, { zone: true }),
              })} `
            : null}
          {current?.lifecycle !== 'published'
            ? t('data.stepList.publishToRun')
            : t('data.stepList.runsKeepUsing', { version: current.version })}
        </p>
      ) : null}
      <div className="mt-3">
        <Field label={t('data.pipelineSteps.description')}>
          <BoardTextarea
            aria-label={t('data.pipelineSteps.description')}
            rows={1}
            placeholder={t('data.pipelineSteps.whatPipeline')}
            value={config.description ?? ''}
            onChange={(e) =>
              editor.setConfig((c) => {
                const { description: _d, ...rest } = c

                return e.target.value
                  ? { ...rest, description: e.target.value }
                  : rest
              })
            }
          />
        </Field>
      </div>
      {aboutPipeline.length ? (
        <ul className="m-0 mt-3 flex list-none flex-col gap-0.5 p-0 text-label text-danger-text">
          {aboutPipeline.slice(0, 6).map((error) => (
            <li key={`${error.field}:${error.message}`}>{error.message}</li>
          ))}
        </ul>
      ) : null}
    </InspectorSection>
  )
}
