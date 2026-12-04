import { t } from '#/copy'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '#/components/ui/button'
import { Field } from '#/components/ui/input'
import { Notice } from '#/components/ui/alert'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { Textarea } from '#/components/inventory/list'
import { DataClientError } from '#/lib/data-client'
import { createAmendment, sign002DataClient } from '#/lib/sign-002'
import {
  fetchWorkspaceGeneral,
  workspaceGeneralQueryKey,
} from '#/lib/workspace-general'
import type { CreateAmendmentResult } from '#/lib/sign-002'

export function AmendNotebookDialog({
  open,
  onOpenChange,
  recordId,
  onAmended,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  recordId: string
  onAmended: (result: CreateAmendmentResult) => void | Promise<void>
}) {
  const [note, setNote] = useState('')

  const general = useQuery({
    queryKey: workspaceGeneralQueryKey,
    queryFn: () => fetchWorkspaceGeneral(),
    enabled: open,
  })

  const reasonRequired = general.data?.requireChangeReason ?? true

  const amend = useMutation({
    mutationFn: () =>
      createAmendment(sign002DataClient, {
        recordId,
        note: note.trim() || undefined,
      }),
    onSuccess: async (result) => {
      setNote('')

      await onAmended(result)
      onOpenChange(false)
    },
  })

  const errorMessage =
    amend.error instanceof DataClientError
      ? amend.error.message
      : amend.error instanceof Error
        ? amend.error.message
        : null

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setNote('')
        onOpenChange(next)
      }}
    >
      <DialogContent className="w-[min(520px,calc(100vw-32px))]">
        <DialogHeader
          title={t('notebook.amendNotebookDialog.title')}
          description={t('notebook.amendNotebookDialog.description')}
        />
        <DialogBody>
          <Field
            label={t('notebook.amendNotebookDialog.label')}
            hint={
              reasonRequired
                ? undefined
                : t('notebook.amendNotebookDialog.optionalHint')
            }
          >
            <Textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              aria-label={t('notebook.amendNotebookDialog.label')}
              aria-required={reasonRequired}
              placeholder={t('notebook.amendNotebookDialog.placeholder')}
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
            disabled={amend.isPending || (reasonRequired && !note.trim())}
            onClick={() => amend.mutate()}
          >
            {t('notebook.amendNotebookDialog.confirmAmendment')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
