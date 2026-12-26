import { useState } from 'react'
import type { ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import { t } from '#/copy'
import { toast } from '#/components/ui/sonner'
import { RunDialog } from '#/components/pipelines/run-dialog'
import type { RunDetails } from '#/components/pipelines/run-dialog'
import {
  runNeedsDetails,
  startAndExecuteRun,
} from '#/components/pipelines/pipelines-data'
import type {
  PipelineDefinitionVersionWire,
  PipelineRunWire,
} from '#/lib/pipelines/types'

interface Target {
  pipelineName: string
  version: PipelineDefinitionVersionWire

  retryOf?: PipelineRunWire

  rerunOn?: PipelineRunWire

  initial?: Partial<RunDetails>
}

export function useRunLauncher(
  workspaceId: string,
  onStarted?: (run: PipelineRunWire) => void,
) {
  const queryClient = useQueryClient()
  const [target, setTarget] = useState<Target | null>(null)

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ['ui-port', 'pipelines'] })

  const start = useMutation({
    mutationFn: (input: { target: Target; details: RunDetails }) =>
      startAndExecuteRun(
        {
          workspaceId,
          definitionVersionId: input.target.version.id,
          triggerKind: 'manual',
          retryOfRunId: input.target.retryOf?.id ?? null,
          inputVersions: input.details.inputVersions,
          parameters: input.details.parameters,
        },
        ({ error }) => {
          void refresh()

          if (error)
            toast.error(t('data.useRunLauncher.runStartedButCould'), {
              description: error.message,
            })
        },
      ),
    onSuccess: (started, { target: launch }) => {
      void refresh()
      setTarget(null)

      // The same version on the same inputs is run once, so a repeat gets that
      // earlier run back, already finished.
      if (started.status === 'succeeded')
        toast(
          t('data.useRunLauncher.alreadyRan', {
            pipelineName: launch.pipelineName,
          }),
          { description: t('data.useRunLauncher.alreadyRanDetail') },
        )
      else
        toast(
          launch.retryOf
            ? t('data.useRunLauncher.retryStarted', {
                pipelineName: launch.pipelineName,
              })
            : launch.rerunOn
              ? t('data.useRunLauncher.runStartedVersion', {
                  pipelineName: launch.pipelineName,
                  value: String(launch.version.version),
                })
              : t('data.useRunLauncher.runStarted', {
                  pipelineName: launch.pipelineName,
                }),
          {
            description: t('data.useRunLauncher.runningNowOpenRun'),
          },
        )
      onStarted?.(started)
    },
    onError: (error) => {
      toast.error(t('data.useRunLauncher.couldStartRun'), {
        description:
          error instanceof Error
            ? error.message
            : t('data.useRunLauncher.databaseRefused'),
      })
    },
  })

  const launch = (next: Target) => {
    const retried = next.retryOf ?? next.rerunOn

    if (!retried && runNeedsDetails(next.version)) {
      setTarget(next)

      return
    }

    start.mutate({
      target: next,
      details: {
        inputVersions: retried?.input_versions ?? {},
        parameters: retried?.parameters ?? {},
      },
    })
  }

  const dialog: ReactNode = target ? (
    <RunDialog
      pipelineName={target.pipelineName}
      version={target.version}
      initial={target.initial}
      busy={start.isPending}
      onClose={() => setTarget(null)}
      onSubmit={(details) => start.mutate({ target, details })}
    />
  ) : null

  return { launch, pending: start.isPending, dialog }
}
