import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { Field, Input } from '#/components/ui/input'
import { toast } from '#/components/ui/sonner'
import { notebookDataClient } from '#/lib/notebook-data'
import { undoToast } from '#/lib/undo-toast'
import { uploadProjectFile } from '#/lib/upload-project-file'
import { t } from '#/copy'

import {
  deleteProjectFile,
  renameProjectFile,
  restoreProjectFile,
} from './-files-data'
import type { ProjectFile } from './-files-data'

const FILES_KEY = ['ui-port', 'project-files'] as const

function messageOf(error: Error, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback
}

export function UploadFilesButton({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient()
  const input = useRef<HTMLInputElement>(null)

  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      const results = await Promise.allSettled(
        files.map((file) =>
          uploadProjectFile(projectId, file, {
            authorize: t('projects.projectFiles.upload.refused'),
            upload: t('projects.projectFiles.upload.failed'),
          }),
        ),
      )

      const failed = results.flatMap((result, index) =>
        result.status === 'rejected'
          ? [
              `${files[index].name}: ${messageOf(result.reason instanceof Error ? result.reason : new Error(''), '')}`.trim(),
            ]
          : [],
      )

      return { sent: files.length - failed.length, failed }
    },
    onSuccess: ({ sent, failed }) => {
      void queryClient.invalidateQueries({ queryKey: FILES_KEY })

      if (sent > 0)
        toast(t('projects.projectFiles.upload.done', { count: sent }))

      for (const line of failed) toast.error(line)
    },
  })

  return (
    <>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        data-testid="project-file-input"
        aria-label={t('projects.projectFiles.upload.choose')}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])]

          event.target.value = ''

          if (files.length) upload.mutate(files)
        }}
      />
      <Button
        size="sm"
        variant="primary"
        icon="upload"
        disabled={upload.isPending}
        onClick={() => input.current?.click()}
      >
        {upload.isPending
          ? t('projects.projectFiles.upload.sending')
          : t('projects.projectFiles.upload.button')}
      </Button>
    </>
  )
}

/** What a file row can do. The dialogs live with the list, not the row. */
export function useFileActions() {
  const queryClient = useQueryClient()
  const refresh = () => queryClient.invalidateQueries({ queryKey: FILES_KEY })

  const rename = useMutation({
    mutationFn: (input: { file: ProjectFile; name: string }) =>
      renameProjectFile(notebookDataClient, input.file, input.name),
    onSuccess: async () => {
      await refresh()
      toast(t('projects.projectFiles.rename.done'))
    },
    onError: (error) =>
      toast.error(messageOf(error, t('projects.projectFiles.rename.failed'))),
  })

  const remove = useMutation({
    mutationFn: (file: ProjectFile) =>
      deleteProjectFile(notebookDataClient, file).then(() => file),
    onSuccess: async (file) => {
      await refresh()
      undoToast(
        t('projects.projectFiles.delete.done', { name: file.name }),
        () =>
          restoreProjectFile(notebookDataClient, {
            fileId: file.fileId,
            // Deleting moved the file on one version.
            version: (file.version ?? 0) + 1,
          }),
        () => void refresh(),
      )
    },
    onError: (error) =>
      toast.error(messageOf(error, t('projects.projectFiles.delete.failed'))),
  })

  const restore = useMutation({
    mutationFn: (file: ProjectFile) =>
      restoreProjectFile(notebookDataClient, file).then(() => file),
    onSuccess: async (file) => {
      await refresh()
      toast(t('projects.projectFiles.restore.done', { name: file.name }))
    },
    onError: (error) =>
      toast.error(messageOf(error, t('projects.projectFiles.restore.failed'))),
  })

  return { rename, remove, restore }
}

export function FileRowMenu({
  file,
  deleted,
  onRename,
  onDelete,
  onRestore,
}: {
  file: ProjectFile
  deleted: boolean
  onRename: (file: ProjectFile) => void
  onDelete: (file: ProjectFile) => void
  onRestore: (file: ProjectFile) => void
}) {
  if (!file.fileId || file.version === null) return null

  if (deleted)
    return (
      <Button size="sm" onClick={() => onRestore(file)}>
        {t('projects.projectFiles.restore.action')}
      </Button>
    )

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            size="sm"
            variant="secondary"
            icon="more"
            aria-label={t('projects.projectFiles.menu', { name: file.name })}
          />
        }
      />
      <DropdownMenuContent align="end" className="min-w-[160px]">
        <DropdownMenuItem icon="edit" onClick={() => onRename(file)}>
          {t('common.actions.rename')}
        </DropdownMenuItem>
        <DropdownMenuItem icon="archive" danger onClick={() => onDelete(file)}>
          {t('projects.projectFiles.delete.action')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function RenameFileDialog({
  file,
  actions,
  onClose,
}: {
  file: ProjectFile | null
  actions: ReturnType<typeof useFileActions>
  onClose: () => void
}) {
  const [name, setName] = useState('')
  const [seen, setSeen] = useState<ProjectFile | null>(null)

  if (file !== seen) {
    setSeen(file)

    if (file) setName(file.name)
  }

  const save = () => {
    if (!file || !name.trim() || name.trim() === file.name) return
    actions.rename.mutate({ file, name: name.trim() }, { onSuccess: onClose })
  }

  return (
    <Dialog
      open={file !== null}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent className="w-[min(420px,calc(100vw-32px))]">
        <DialogHeader title={t('projects.projectFiles.rename.title')} />
        <DialogBody>
          <Field label={t('projects.projectFiles.rename.name')} required>
            <Input
              value={name}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') save()
              }}
            />
          </Field>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            disabled={
              actions.rename.isPending ||
              !name.trim() ||
              name.trim() === file?.name
            }
            onClick={save}
          >
            {t('common.actions.rename')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
