import { useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import { useWritableProjects } from '#/components/projects/use-writable-projects'
import { SearchableSelect } from '#/components/record-picker/searchable-select'
import { Button } from '#/components/ui/button'
import { DateField } from '#/components/ui/date-field'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { Textarea } from '#/components/inventory/list'
import { Field, Input } from '#/components/ui/input'
import { toast } from '#/components/ui/sonner'
import { t } from '#/copy'

import { createStudy, studyKeys } from './study-data'

export function NewStudyDialog({
  open,
  onOpenChange,
  workspaceId,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  workspaceId: string
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [projectId, setProjectId] = useState('')
  const [startsOn, setStartsOn] = useState<string | undefined>()
  const [endsOn, setEndsOn] = useState<string | undefined>()

  const projects = useWritableProjects(open)

  const create = useMutation({
    mutationFn: () =>
      createStudy({
        workspaceId,
        title,
        description,
        homeProjectId: projectId,
        startsOn,
        endsOn,
      }),
    onSuccess: (study) => {
      void queryClient.invalidateQueries({ queryKey: studyKeys.all })
      setTitle('')
      setDescription('')
      setProjectId('')
      setStartsOn(undefined)
      setEndsOn(undefined)
      onOpenChange(false)
      void navigate({
        to: '/records/$recordId',
        params: { recordId: study.id },
      })
    },
    onError: (error) =>
      toast.error(
        error instanceof Error && error.message
          ? error.message
          : t('studies.create.failed'),
      ),
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(520px,calc(100vw-32px))]">
        <DialogHeader title={t('studies.create.title')} />
        <DialogBody>
          <form
            id="new-study-form"
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault()

              if (title.trim()) create.mutate()
            }}
          >
            <Field label={t('studies.create.name')} required>
              <Input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                maxLength={300}
                autoFocus
              />
            </Field>
            <Field label={t('common.description.label')}>
              <Textarea
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                rows={3}
                maxLength={20000}
                placeholder={t('studies.create.descriptionPlaceholder')}
              />
            </Field>
            <Field label={t('studies.create.project')}>
              <SearchableSelect
                noun="project"
                value={projectId}
                onValueChange={setProjectId}
              >
                <option value="">{t('studies.create.noProject')}</option>
                {projects.usable.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.title}
                  </option>
                ))}
              </SearchableSelect>
            </Field>
            <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
              <Field label={t('studies.create.starts')}>
                <DateField
                  value={startsOn}
                  onChange={setStartsOn}
                  label={t('studies.create.starts')}
                  max={endsOn}
                />
              </Field>
              <Field label={t('studies.create.ends')}>
                <DateField
                  value={endsOn}
                  onChange={setEndsOn}
                  label={t('studies.create.ends')}
                  min={startsOn}
                />
              </Field>
            </div>
          </form>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button variant="quiet" />}>
            {t('studies.create.cancel')}
          </DialogClose>
          <Button
            type="submit"
            form="new-study-form"
            variant="primary"
            disabled={!title.trim() || create.isPending}
          >
            {create.isPending
              ? t('studies.create.creating')
              : t('studies.create.submit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
