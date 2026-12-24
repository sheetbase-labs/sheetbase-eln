import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'

import { Notice } from '#/components/ui/alert'

import { SettingsHeader } from '#/components/settings/settings-page'
import { Button } from '#/components/ui/button'
import { Stepper } from '#/components/ui/stepper'
import { createDataClient } from '#/lib/data-client'
import { primaryAction, useCheckRun, useStartMove } from './move-in-actions'
import { t } from '#/copy'
import { REQUIRED_TARGETS } from '#/lib/move-in/kinds'
import { openLabMoves } from '#/lib/move-in/client'
import {
  MOVE_STEPS,
  draftItemCount,
  updateDraft,
  useDraft,
  valueRows,
} from '#/lib/move-in/draft'
import type { MoveStep } from '#/lib/move-in/draft'
import { CheckStep } from './check-step'
import { ColumnsStep } from './columns-step'
import { FilesStep } from './files-step'
import { guessChoices, useMoveOptions } from './move-options'
import { ValuesStep } from './values-step'

const client = createDataClient()

export function MoveInPage({ workspaceId }: { workspaceId: string }) {
  const draft = useDraft()
  const options = useMoveOptions(workspaceId)
  const [step, setStep] = useState<MoveStep>('files')
  const index = MOVE_STEPS.indexOf(step)

  const open = useQuery({
    queryKey: ['lab-moves', 'open'],
    queryFn: () => openLabMoves(client),
  })

  const rows = useMemo(() => valueRows(draft.files), [draft.files])
  const total = draftItemCount(draft.files, draft.attachments)

  const checkError = useCheckRun(step, draft)

  const start = useStartMove(draft)

  const missingName = draft.files.some((file) =>
    REQUIRED_TARGETS[file.kind].every(
      (target) => !file.columns.some((c) => c.target === target),
    ),
  )

  const go = (next: MoveStep) => {
    if (next === 'values') {
      // A first guess for every value that has no choice yet.
      updateDraft((d) => {
        const guesses = guessChoices(rows, options, (target) =>
          d.files.some(
            (f) =>
              (target === 'firstMadeBy' && f.kind === 'people') ||
              (target === 'project' && f.kind === 'projects'),
          ),
        )

        const choices = new Map(d.choices)

        for (const [key, choice] of guesses)
          if (!choices.has(key)) choices.set(key, choice)

        return { ...d, choices }
      })
    }

    setStep(next)
  }

  const check = draft.check

  const action = primaryAction(step, {
    draft,
    total,
    loading: options.loading,
    missingName,
    pending: start.isPending,
    go,
    start: () => start.mutate(),
  })

  return (
    <>
      <SettingsHeader
        title={t('moveIn.title')}
        actions={
          <>
            {index > 0 ? (
              <Button
                variant="secondary"
                disabled={start.isPending}
                onClick={() => setStep(MOVE_STEPS[index - 1])}
              >
                {t('moveIn.back')}
              </Button>
            ) : null}
            {action ? (
              <Button
                variant="primary"
                disabled={action.disabled}
                onClick={action.onClick}
              >
                {action.label}
              </Button>
            ) : null}
          </>
        }
      >
        {draft.source
          ? t('moveIn.fromNoPerson', { source: draft.source })
          : null}
      </SettingsHeader>
      {open.data?.map((move) => (
        <div key={move.id} className="px-4 pt-5 md:px-6">
          <Notice
            tone="warn"
            action={
              <Button
                size="sm"
                nativeButton={false}
                render={
                  <Link
                    to="/settings/lab/move-in/$moveId"
                    params={{ moveId: move.id }}
                  />
                }
              >
                {t('moveIn.rerun.openAction')}
              </Button>
            }
          >
            {t('moveIn.rerun.open')}: {move.source}
          </Notice>
        </div>
      ))}
      <div className="px-4 pt-5 md:px-6">
        <Stepper
          label={t('moveIn.title')}
          current={index + 1}
          steps={MOVE_STEPS.map((s) => t(`moveIn.steps.${s}`))}
        />
      </div>
      {step === 'files' ? (
        <FilesStep draft={draft} check={check} options={options} />
      ) : null}
      {step === 'columns' ? <ColumnsStep draft={draft} /> : null}
      {step === 'values' ? (
        <ValuesStep draft={draft} rows={rows} options={options} />
      ) : null}
      {step === 'check' ? (
        <CheckStep draft={draft} check={check} error={checkError} />
      ) : null}
    </>
  )
}
