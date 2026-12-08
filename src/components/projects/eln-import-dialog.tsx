import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'

import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { FileDrop } from '#/components/ui/file-drop'
import { ObjectLink } from '#/components/ui/object-link'
import { toast } from '#/components/ui/sonner'
import { t } from '#/copy'
import { importElnArchive, validateElnFile } from '#/lib/eln/import-client'
import type { ElnImportReply } from '#/lib/eln/import-client'
import { notebookQueryKeys } from '#/lib/notebook-data'

function validate(file: File) {
  const checked = validateElnFile(file)

  if (checked.ok) return checked

  return {
    ok: false as const,
    message:
      checked.reason === 'not_eln'
        ? t('projects.elnImport.notEln')
        : t('projects.elnImport.tooLarge'),
  }
}

function ImportResult({ reply }: { reply: ElnImportReply }) {
  const files = reply.created.reduce((sum, c) => sum + c.files, 0)

  return (
    <div className="flex flex-col gap-3" data-testid="eln-import-result">
      <p role="status" className="m-0 text-body font-medium">
        {t('projects.elnImport.done', { count: reply.created.length })}
        {files > 0 ? (
          <span className="font-normal text-fg-muted">
            {' · '}
            {t('projects.elnImport.files', { count: files })}
          </span>
        ) : null}
      </p>
      <ul className="m-0 grid list-none gap-1 p-0">
        {reply.created.map((experiment) => (
          <li key={experiment.id} className="flex min-w-0 gap-2 text-body">
            <ObjectLink
              kind="experiment"
              id={experiment.id}
              identifier={experiment.identifier}
            />
            <span className="truncate">{experiment.title}</span>
          </li>
        ))}
      </ul>
      {reply.warnings.length > 0 ? (
        <div className="flex flex-col gap-1">
          <p className="m-0 text-label font-medium text-fg-muted">
            {t('projects.elnImport.left', { count: reply.warnings.length })}
          </p>
          <ul className="m-0 grid list-disc gap-1 pl-4 text-label text-fg-muted">
            {reply.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}

export function ElnImportButton({
  onOpen,
  variant,
}: {
  onOpen: () => void
  variant?: 'primary'
}) {
  return (
    <Button icon="upload" variant={variant} onClick={onOpen}>
      {t('projects.elnImport.open')}
    </Button>
  )
}

// Kept above the page's empty-state and list layouts by its owner: new
// experiments arrive through the live event stream while the result is open,
// and the layout under the dialog changes shape when the first one lands.
export function ElnImportDialog({
  projectId,
  open,
  onOpenChange,
}: {
  projectId: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [reply, setReply] = useState<ElnImportReply | null>(null)
  const queryClient = useQueryClient()

  const close = () => {
    onOpenChange(false)

    if (reply) {
      void queryClient.invalidateQueries({
        queryKey: notebookQueryKeys.records(projectId),
      })
      void queryClient.invalidateQueries({
        queryKey: notebookQueryKeys.projectsList(),
      })
    }

    setReply(null)
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? null : close())}>
      <DialogContent>
        <DialogHeader
          title={t('projects.elnImport.title')}
          description={t('projects.elnImport.description')}
        />
        <DialogBody>
          {reply ? (
            <ImportResult reply={reply} />
          ) : (
            <FileDrop
              label={t('projects.elnImport.drop')}
              inputLabel={t('projects.elnImport.inputLabel')}
              hint={t('projects.elnImport.dropHint')}
              accept=".eln"
              validate={validate}
              onFile={async (file) => {
                if (!file) return

                const result = await importElnArchive(
                  projectId,
                  file,
                  t('projects.elnImport.failed'),
                )

                setReply(result)
                toast.success(
                  t('projects.elnImport.toast', {
                    count: result.created.length,
                  }),
                )
              }}
            />
          )}
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button />}>
            {reply
              ? t('projects.elnImport.close')
              : t('projects.elnImport.cancel')}
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
