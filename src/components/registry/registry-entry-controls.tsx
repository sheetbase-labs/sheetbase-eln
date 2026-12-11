import { useState } from 'react'

import { RecordStateLine } from '#/components/record-page/record-state-line'
import { Button } from '#/components/ui/button'
import { DropdownMenuItem } from '#/components/ui/dropdown-menu'
import { t } from '#/copy'

import { RegistryRetireDialog, useRetireEntry } from './registry-lineage'

interface RegistryEntryRecord {
  id: string
  identifier: string
  archivedAt: string | null
  metadataVersion: number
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
  record: RegistryEntryRecord
  isRegistry: boolean
  canWrite: boolean
  /** The ⋯ items the page offers anyway; Retire goes in front of them. */
  moreItems: React.ReactNode
  /** A state line that outranks "retired", such as the locked line. */
  otherStateLine: React.ReactNode
}) {
  const [confirming, setConfirming] = useState(false)
  const retired = Boolean(record.archivedAt)

  const restore = useRetireEntry({
    recordId: record.id,
    retired: true,
    metadataVersion: record.metadataVersion,
  })

  if (!isRegistry)
    return { more: moreItems, stateLine: otherStateLine, dialog: null }

  const retiredLine = retired ? (
    <RecordStateLine
      tone="info"
      action={
        canWrite ? (
          <Button
            size="sm"
            disabled={restore.isPending}
            onClick={() => restore.mutate()}
          >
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
        {canWrite && !retired ? (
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
      />
    ),
  }
}
