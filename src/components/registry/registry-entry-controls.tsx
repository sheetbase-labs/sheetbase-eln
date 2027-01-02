import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { RecordStateLine } from '#/components/record-page/record-state-line'
import { Button } from '#/components/ui/button'
import { DropdownMenuItem } from '#/components/ui/dropdown-menu'
import { toast } from '#/components/ui/sonner'
import { shellRecordEntity } from '#/components/models/record-instant'
import { t } from '#/copy'
import { messageOf, registryKeys } from '#/lib/bio-registry'
import { useInstantSave } from '#/lib/instant'
import { describeFieldEditError } from '#/lib/model-record-edit'
import {
  notebookDataClient,
  notebookQueryKeys,
  toRecord,
} from '#/lib/notebook-data'
import type { NotebookRecord, RecordWire } from '#/lib/notebook-data'
import { useCanArchive } from '#/lib/use-can-archive'

import { RegistryRetireDialog } from './registry-lineage'

/**
 * Retire and Restore on the shared save path: the state line and ⋯ menu
 * change at once, the save runs behind, and a refusal puts them back with
 * the reason. Retiring offers Undo.
 */
function useInstantRetire(record: NotebookRecord) {
  const queryClient = useQueryClient()

  const save = useInstantSave(shellRecordEntity, {
    key: () => record.id,
    apply: (draft, retire: boolean) => {
      draft.archivedAt = retire ? new Date().toISOString() : null
    },
    save: (retire, confirmed) =>
      notebookDataClient.rpc<RecordWire>(
        retire ? 'archive_record' : 'restore_record',
        {
          p_record_id: confirmed.id,
          p_expected_metadata_version: confirmed.metadataVersion,
        },
      ),
    row: (row) => toRecord(row),
    describeError: (error) =>
      ['SB001', 'stale_version'].includes(
        'code' in error ? String(error.code) : '',
      )
        ? describeFieldEditError(error)
        : messageOf(error, t('registry.entry.couldNotChange')),
    // The details, lineage and registry lists follow once it lands.
    invalidates: () => [registryKeys.all, ['ui-port', 'record-models']],
    refetch: () =>
      queryClient.invalidateQueries({
        queryKey: notebookQueryKeys.record(record.id),
      }),
  })

  return {
    retire: () => {
      void save.run(true)
      toast(t('registry.entry.retired'), {
        action: {
          label: t('common.actions.undo'),
          onClick: () => void save.run(false),
        },
      })
    },
    restore: () => void save.run(false),
  }
}

/**
 * What a registry entry adds to the shared record page: Retire in the ⋯ menu,
 * and one state line with Restore once it is retired. Other kinds pass
 * through what the page already offers.
 */
export function useRegistryEntryControls({
  record,
  isRegistry,
  canWrite,
  moreItems,
  otherStateLine,
}: {
  record: NotebookRecord
  isRegistry: boolean
  canWrite: boolean
  /** The ⋯ items the page offers anyway; Retire goes in front of them. */
  moreItems: React.ReactNode
  /** A state line that outranks "retired", such as the locked line. */
  otherStateLine: React.ReactNode
}) {
  const [confirming, setConfirming] = useState(false)
  const retired = Boolean(record.archivedAt)

  const canRetire = useCanArchive({
    recordId: record.id,
    kind: record.kind,
    status: record.status,
    closed: !isRegistry || retired || Boolean(record.lockedAt),
  })

  const change = useInstantRetire(record)

  if (!isRegistry)
    return { more: moreItems, stateLine: otherStateLine, dialog: null }

  const retiredLine = retired ? (
    <RecordStateLine
      tone="info"
      action={
        canWrite ? (
          <Button size="sm" onClick={change.restore}>
            {t('registry.entry.restore')}
          </Button>
        ) : null
      }
    >
      {t('registry.entry.retiredBanner')}
    </RecordStateLine>
  ) : null

  return {
    more: (
      <>
        {canWrite && canRetire ? (
          <DropdownMenuItem icon="archive" onClick={() => setConfirming(true)}>
            {t('registry.entry.retire')}
          </DropdownMenuItem>
        ) : null}
        {moreItems}
      </>
    ),
    stateLine: otherStateLine ?? retiredLine,
    dialog: (
      <RegistryRetireDialog
        recordId={record.id}
        identifier={record.identifier}
        metadataVersion={record.metadataVersion}
        open={confirming}
        onOpenChange={setConfirming}
        onConfirm={() => {
          setConfirming(false)
          change.retire()
        }}
      />
    ),
  }
}
