import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { SearchableSelect } from '#/components/record-picker/searchable-select'
import { Button } from '#/components/ui/button'
import { Notice } from '#/components/ui/alert'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { Field } from '#/components/ui/input'
import { toast } from '#/components/ui/sonner'
import { projectDataClient } from '#/components/projects/project-data'
import {
  fetchFolderChoices,
  fetchFolderPlacement,
  folderItemKeys,
  moveItemToFolder,
} from '#/lib/folder-items'
import type { FolderChoice, FolderItemKind } from '#/lib/folder-items'
import { t } from '#/copy'

const NONE = '__none__'

export interface MoveToFolderTarget {
  kind: FolderItemKind
  id: string
  name: string

  /** The project the object belongs to; null for one that has none. */
  projectId: string | null
}

/** Label a folder with the folders above it, so same-named folders stay apart. */
export function folderPath(
  folder: FolderChoice,
  byId: ReadonlyMap<string, FolderChoice>,
): string {
  const parts = [folder.name]
  let parent = folder.parentId ? byId.get(folder.parentId) : undefined
  let guard = 0

  while (parent && guard < 20) {
    parts.unshift(parent.name)
    parent = parent.parentId ? byId.get(parent.parentId) : undefined
    guard += 1
  }

  return parts.join(' / ')
}

export function MoveToFolderDialog({
  target,
  open,
  onOpenChange,
}: {
  target: MoveToFolderTarget
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const queryClient = useQueryClient()
  const [choice, setChoice] = useState<string | null>(null)

  const folders = useQuery({
    queryKey: folderItemKeys.folders(target.projectId),
    queryFn: () => fetchFolderChoices(target.projectId),
    enabled: open,
  })

  const placement = useQuery({
    queryKey: folderItemKeys.placement(target.kind, target.id),
    queryFn: () => fetchFolderPlacement(target.kind, target.id),
    enabled: open,
  })

  // Folders of other projects need their project named.
  const projects = useQuery({
    queryKey: ['folder-items', 'project-titles'],
    queryFn: () =>
      projectDataClient.list<{ id: string; title: string }>(
        'projects',
        '?select=id,title',
      ),
    enabled: open && target.projectId === null,
  })

  const choices = useMemo(() => folders.data ?? [], [folders.data])

  const byId = useMemo(
    () => new Map(choices.map((folder) => [folder.id, folder])),
    [choices],
  )

  const projectTitle = useMemo(
    () => new Map((projects.data ?? []).map((p) => [p.id, p.title])),
    [projects.data],
  )

  const label = (folder: FolderChoice) =>
    target.projectId === null
      ? t('projects.projectFolders.move.path', {
          project: projectTitle.get(folder.projectId) ?? '',
          folder: folderPath(folder, byId),
        })
      : folderPath(folder, byId)

  const current = placement.data ?? NONE
  const value = choice ?? current

  const move = useMutation({
    mutationFn: (folderId: string | null) =>
      moveItemToFolder(target.kind, target.id, folderId),
    onSuccess: (_moved, folderId) => {
      void queryClient.invalidateQueries({ queryKey: folderItemKeys.all })

      const dest = folderId
        ? (choices.find((folder) => folder.id === folderId)?.name ?? '')
        : t('projects.projectFolders.unfiled')

      toast(t('folders.moveTo.moved', { name: target.name, dest }))
      onOpenChange(false)
    },
    onError: (error) =>
      toast.error(
        error instanceof Error ? error.message : t('folders.moveTo.failed'),
      ),
  })

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setChoice(null)
        onOpenChange(next)
      }}
    >
      <DialogContent className="w-[min(520px,calc(100vw-32px))]">
        <DialogHeader
          title={t('folders.moveTo.title', { name: target.name })}
        />
        <DialogBody>
          <Field label={t('projects.projectFolders.move.to')}>
            <SearchableSelect
              noun="folder"
              aria-label={t('projects.projectFolders.move.destination')}
              value={value}
              onValueChange={setChoice}
            >
              <option value={NONE}>
                {t('projects.projectFolders.unfiled')}
              </option>
              {choices.map((folder) => (
                <option key={folder.id} value={folder.id}>
                  {label(folder)}
                </option>
              ))}
            </SearchableSelect>
          </Field>
          {folders.isSuccess && choices.length === 0 ? (
            <Notice icon="info">{t('folders.moveTo.noFolders')}</Notice>
          ) : (
            <Notice icon="info">
              {t('projects.projectFolders.move.notice')}
            </Notice>
          )}
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            disabled={
              move.isPending || !placement.isSuccess || value === current
            }
            onClick={() => move.mutate(value === NONE ? null : value)}
          >
            {t('projects.projectFolders.move.action')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
