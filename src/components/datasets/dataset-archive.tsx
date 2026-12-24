import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import { t } from '#/copy'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { undoToast } from '#/lib/undo-toast'
import { archiveDataset, restoreDataset } from '#/lib/dataset-product'
import { notebookDataClient } from '#/lib/notebook-data'
import { datasetListQueryKeys } from './datasets-data'
import type { DatasetListRow } from './datasets-data'

export function DatasetArchive({
  datasetId,
  name,
  archived,
  canEdit,
  onDone,
  client = notebookDataClient,
  open: controlledOpen,
  onOpenChange,
}: {
  datasetId: string
  name: string
  archived: boolean
  canEdit: boolean
  onDone?: (archived: boolean) => void
  client?: typeof notebookDataClient

  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const queryClient = useQueryClient()
  const [ownOpen, setOwnOpen] = useState(false)
  const controlled = controlledOpen !== undefined
  const open = controlled ? controlledOpen : ownOpen
  const setOpen = controlled ? (onOpenChange ?? (() => {})) : setOwnOpen

  const run = useMutation({
    mutationFn: async () => {
      const found = await client.list<{ revision: number | string }>(
        'datasets',
        `?id=eq.${encodeURIComponent(datasetId)}&select=revision`,
      )

      const expectedRevision = Number(found.at(0)?.revision ?? 0)

      return archived
        ? restoreDataset(client, { datasetId, expectedRevision })
        : archiveDataset(client, { datasetId, expectedRevision })
    },
    // The dataset moves in the list and on its page at once; if the server
    // refuses, it goes back and the dialog opens again with the reason.
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: datasetListQueryKeys.page })

      const before = queryClient.getQueryData<DatasetListRow[]>(
        datasetListQueryKeys.page,
      )

      queryClient.setQueryData<DatasetListRow[]>(
        datasetListQueryKeys.page,
        before?.map((row) =>
          row.uuid === datasetId ? { ...row, archived: !archived } : row,
        ),
      )

      setOpen(false)
      onDone?.(!archived)

      return { before }
    },
    onError: (_error, _input, context) => {
      queryClient.setQueryData(datasetListQueryKeys.page, context?.before)
      setOpen(true)
    },
    onSuccess: (result) => {
      const refresh = () =>
        void queryClient.invalidateQueries({ queryKey: ['ui-port'] })

      refresh()
      undoToast(
        archived
          ? t('data.datasetArchive.datasetRestored')
          : t('data.datasetArchive.datasetArchived'),
        () => {
          const input = {
            datasetId,
            expectedRevision: Number(result.revision),
          }

          return archived
            ? archiveDataset(client, input)
            : restoreDataset(client, input)
        },
        () => {
          refresh()
          onDone?.(archived)
        },
      )
    },
  })

  if (!canEdit) return null

  return (
    <>
      {controlled ? null : (
        <Button onClick={() => setOpen(true)}>
          {archived
            ? t('data.datasetArchive.restoreDataset')
            : t('data.datasetArchive.archiveDataset')}
        </Button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="w-[min(480px,calc(100vw-32px))]">
          <ArchiveConfirmation
            name={name}
            archived={archived}
            failed={run.isError}
            error={run.error}
            pending={run.isPending}
            onConfirm={() => run.mutate()}
          />
        </DialogContent>
      </Dialog>
    </>
  )
}

function ArchiveConfirmation({
  name,
  archived,
  failed,
  error,
  pending,
  onConfirm,
}: {
  name: string
  archived: boolean
  failed: boolean
  error: Error | null
  pending: boolean
  onConfirm: () => void
}) {
  return (
    <>
      <DialogHeader
        title={
          archived
            ? t('data.datasetArchive.restoreTitle', { name })
            : t('data.datasetArchive.archiveTitle', { name })
        }
        description={
          archived
            ? t('data.datasetArchive.returnsDatasetsListRows')
            : t('data.datasetArchive.leavesDatasetsListBut')
        }
      />
      <DialogBody>
        {failed ? (
          <p role="alert" className="m-0 text-label text-danger-text">
            {error instanceof Error
              ? error.message
              : archived
                ? t('data.datasetArchive.couldRestore')
                : t('data.datasetArchive.couldArchive')}
          </p>
        ) : null}
      </DialogBody>
      <DialogFooter>
        <DialogClose render={<Button type="button" />}>
          {t('common.actions.cancel')}
        </DialogClose>
        <Button variant="primary" disabled={pending} onClick={onConfirm}>
          {pending
            ? t('common.states.saving')
            : archived
              ? t('common.actions.restore')
              : t('common.actions.archive')}
        </Button>
      </DialogFooter>
    </>
  )
}
