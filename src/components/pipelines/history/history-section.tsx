import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'

import { DuplicateDialog } from '#/components/pipelines/history/duplicate-dialog'
import { HistoryTable } from '#/components/pipelines/history/history-table'
import { versionMode } from '#/lib/pipelines/version-mode'
import { ReadOnlyVersion } from '#/components/pipelines/history/read-only-version'
import {
  usePipelineDefinition,
  usePipelineVersions,
  useWorkspaceMemberNames,
} from '#/components/pipelines/pipelines-data'
import { Button } from '#/components/ui/button'
import { Section } from '#/components/ui/layout'
import { t } from '#/copy'
import { notebookDataClient } from '#/lib/notebook-data'
import { retirePipelineDefinitionVersion } from '#/lib/pipelines/data'
import { pipelineDataQueryKeys } from '#/components/pipelines/pipelines-data'
import { words } from '#/lib/pipelines/simple/words'
import type { PipelineDefinitionVersionWire } from '#/lib/pipelines/types'

export function HistorySection({
  pipelineId,
  workspaceId,
  canManage = false,
}: {
  pipelineId: string
  workspaceId: string
  canManage?: boolean
}) {
  const queryClient = useQueryClient()
  const definition = usePipelineDefinition(pipelineId)
  const versions = usePipelineVersions(pipelineId)
  const members = useWorkspaceMemberNames()
  const [open, setOpen] = useState<PipelineDefinitionVersionWire | null>(null)

  const [duplicate, setDuplicate] =
    useState<PipelineDefinitionVersionWire | null>(null)

  const list = versions.data ?? []
  const d = definition.data

  return (
    <div id="history" className="mt-6 flex min-w-0 flex-col gap-4">
      <Section title={t('features.pipelineSimple.history.title')}>
        <HistoryTable
          versions={list}
          names={members.data ?? {}}
          convertedVersion={new Set()}
          onOpen={setOpen}
          onDuplicate={setDuplicate}
          onRetire={
            canManage
              ? async (version) => {
                  await retirePipelineDefinitionVersion(notebookDataClient, {
                    workspaceId,
                    versionId: version.id,
                  })
                  await queryClient.invalidateQueries({
                    queryKey: pipelineDataQueryKeys.versions(pipelineId),
                  })
                }
              : undefined
          }
        />
      </Section>
      {open ? (
        <Section
          title={words('history')('readOnly', {
            version: open.version,
            mode: words('mode')(versionMode(open)),
          })}
          action={
            <Button size="sm" onClick={() => setOpen(null)}>
              {t('features.pipelineSimple.history.back')}
            </Button>
          }
        >
          <ReadOnlyVersion version={open} />
        </Section>
      ) : null}
      {duplicate && d ? (
        <DuplicateDialog
          key={duplicate.id}
          open
          onOpenChange={(next) => {
            if (!next) setDuplicate(null)
          }}
          workspaceId={workspaceId}
          versionId={duplicate.id}
          version={duplicate.version}
          mode={words('mode')(versionMode(duplicate))}
          displayId={d.display_id ?? d.key}
          name={d.name}
        />
      ) : null}
    </div>
  )
}
