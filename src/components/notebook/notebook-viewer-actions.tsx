import { t } from '#/copy'
import { useRecordReviewing } from '#/components/notebook/record-actions'
import { useMutation, useQuery } from '@tanstack/react-query'
import * as React from 'react'

import { Notice } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { Field } from '#/components/ui/input'
import { Textarea } from '#/components/ui/textarea'
import { SignaturesTable } from '#/components/review/signatures-table'
import { DataClientError } from '#/lib/data-client'
import { notebookDataClient } from '#/lib/notebook-data'
import { fetchSignaturesForRecord, signatureQueryKeys } from '#/lib/signatures'
import { requestProjectEditAccess } from '#/lib/workspace-access'
import { Card } from '#/components/ui/card'

function blockCommentButton(
  root: HTMLElement | null,
  blockId: string | null,
): HTMLButtonElement | null {
  if (!blockId) return null
  const block = root?.querySelector(`[id="block-${blockId}"]`)

  return (
    block?.querySelector<HTMLButtonElement>(
      '[aria-label^="Comments on block"]:not(:disabled)',
    ) ?? null
  )
}

export function RequestEditAccessDialog({
  open,
  onOpenChange,
  projectId,
  onRequested,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: string

  onRequested: () => void
}) {
  const [reason, setReason] = React.useState('')

  const request = useMutation({
    mutationFn: () =>
      requestProjectEditAccess(notebookDataClient, { projectId, reason }),
    onSuccess: () => {
      setReason('')
      onRequested()
      onOpenChange(false)
    },
  })

  const errorMessage =
    request.error instanceof DataClientError
      ? request.error.message
      : request.error instanceof Error
        ? request.error.message
        : null

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setReason('')
          request.reset()
        }

        onOpenChange(next)
      }}
    >
      <DialogContent className="w-[min(520px,calc(100vw-32px))]">
        <DialogHeader
          title={t('notebook.notebookViewerActions.title')}
          description={t('notebook.notebookViewerActions.description')}
        />
        <DialogBody>
          <Field
            label={t('notebook.notebookViewerActions.label')}
            hint={t('notebook.notebookViewerActions.hint')}
            required
          >
            <Textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              aria-label={t('notebook.notebookViewerActions.ariaLabel')}
            />
          </Field>
          {errorMessage ? <Notice tone="bad">{errorMessage}</Notice> : null}
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            disabled={request.isPending || reason.trim().length === 0}
            onClick={() => request.mutate()}
          >
            {request.isPending
              ? t('notebook.notebookViewerActions.sending')
              : t('notebook.notebookViewerActions.sendRequest')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export interface NotebookViewerActionsProps {
  projectId: string | null

  commentEnabled: boolean

  selectedBlockId: string | null

  documentRef?: React.RefObject<HTMLDivElement | null>

  referenceCopy?: boolean

  editingPane?: { identifier?: string; sameRecord: boolean }

  onEditHere?: () => void
}

function referenceCopyMessage(
  editingPane: NotebookViewerActionsProps['editingPane'],
): string {
  const rest = t('notebook.notebookViewerActions.youCanReadCopy')

  if (editingPane?.sameRecord)
    return t('notebook.notebookViewerActions.referenceCopyAnotherPane', {
      rest,
    })

  const holder = editingPane?.identifier
    ? t('notebook.notebookViewerActions.theIdentifierPane', {
        identifier: editingPane.identifier,
      })
    : t('notebook.notebookViewerActions.anotherPane')

  return t('notebook.notebookViewerActions.readOnlyHereEditing', {
    holder,
    rest,
  })
}

export function NotebookViewerActions({
  projectId,
  commentEnabled,
  selectedBlockId,
  documentRef,
  referenceCopy = false,
  editingPane,
  onEditHere,
}: NotebookViewerActionsProps) {
  const reviewing = useRecordReviewing()
  const [requestOpen, setRequestOpen] = React.useState(false)
  const [requested, setRequested] = React.useState(false)
  const [copied, setCopied] = React.useState(false)
  const [copyError, setCopyError] = React.useState<string | null>(null)
  const [selection, setSelection] = React.useState('')

  React.useEffect(() => {
    const read = () => {
      const current = window.getSelection()
      setSelection(
        current &&
          documentRef?.current?.contains(current.anchorNode) &&
          documentRef.current.contains(current.focusNode)
          ? current.toString()
          : '',
      )
    }

    read()
    document.addEventListener('selectionchange', read)

    return () => document.removeEventListener('selectionchange', read)
  }, [documentRef])

  React.useEffect(() => {
    setCopied(false)
    setCopyError(null)
  }, [selection])

  async function copySelection() {
    if (selection.length === 0) return

    try {
      await navigator.clipboard.writeText(selection)
      setCopyError(null)
      setCopied(true)
    } catch {
      setCopied(false)
      setCopyError(t('notebook.notebookViewerActions.couldNotCopyTo'))
    }
  }

  return (
    <Card
      padding="sm"
      role="status"
      data-print-hide
      className="flex flex-wrap items-center gap-x-2 gap-y-1 bg-surface-muted/40 text-caption"
    >
      <span className="text-fg-muted">
        {reviewing
          ? t('notebook.notebookViewerActions.readingForReview')
          : referenceCopy
            ? referenceCopyMessage(editingPane)
            : t('notebook.notebookViewerActions.youHaveViewAccess')}
      </span>
      {requested ? (
        <span className="font-medium text-fg">
          {t('notebook.notebookViewerActions.editAccessRequestedWaiting')}
        </span>
      ) : null}
      {copyError ? (
        <span role="alert" className="text-danger-text">
          {copyError}
        </span>
      ) : null}
      <span className="ml-auto flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          disabled={selection.length === 0}
          onClick={() => void copySelection()}
        >
          {copied
            ? t('common.states.copied')
            : t('notebook.notebookViewerActions.copySelection')}
        </Button>
        {commentEnabled ? (
          <Button
            type="button"
            size="sm"
            disabled={!selectedBlockId}
            onClick={() =>
              blockCommentButton(
                documentRef?.current ?? null,
                selectedBlockId,
              )?.click()
            }
          >
            {t('notebook.notebookViewerActions.comment')}
          </Button>
        ) : null}
        {referenceCopy && !reviewing ? (
          <Button
            type="button"
            size="sm"
            variant="primary"
            onClick={onEditHere}
          >
            {t('notebook.notebookViewerActions.editHere')}
          </Button>
        ) : null}
        {!referenceCopy && !reviewing && projectId && !requested ? (
          <Button
            type="button"
            size="sm"
            variant="primary"
            onClick={() => setRequestOpen(true)}
          >
            {t('notebook.notebookViewerActions.title')}
          </Button>
        ) : null}
      </span>
      {requestOpen && projectId ? (
        <RequestEditAccessDialog
          open
          onOpenChange={(next) => {
            if (!next) setRequestOpen(false)
          }}
          projectId={projectId}
          onRequested={() => setRequested(true)}
        />
      ) : null}
    </Card>
  )
}

export function NotebookSignedSection({ recordId }: { recordId: string }) {
  const signatures = useQuery({
    queryKey: signatureQueryKeys.forRecord(recordId),
    queryFn: () => fetchSignaturesForRecord(notebookDataClient, recordId),
  })

  return (
    <div className="mt-6 w-full">
      <SignaturesTable
        heading={t('notebook.notebookViewerActions.signatures')}
        signatures={signatures.data ?? []}
        isLoading={signatures.isPending}
        isError={signatures.isError}
      />
    </div>
  )
}
