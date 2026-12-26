import { useState } from 'react'
import type { ReactNode } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import { useWritableProjects } from '#/components/projects/use-writable-projects'
import { projectOption } from '#/components/record-picker/entity-options'
import { PickerSelect } from '#/components/record-picker/entity-picker'
import {
  CreateTrigger,
  useAutoOpenDialog,
} from '#/components/shell/page-create'
import { Notice } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { CreateDialog } from '#/components/ui/create-dialog'
import { Field, Input } from '#/components/ui/input'
import { toast } from '#/components/ui/sonner'
import { notebookDataClient } from '#/lib/notebook-data'
import type { SubmittedRecord } from '#/lib/report-evidence'
import {
  createReport,
  draftReport,
  isPermissionDenied,
  reportKeys,
} from '#/lib/reports'
import { t } from '#/copy'

import { SubmittedExperimentsField } from './submitted-experiments'
import {
  EXPERIMENT_LIMIT,
  useSubmittedExperiments,
} from './use-submitted-experiments'

export function NewReportDialog({
  workspaceId,
  autoOpen = false,
  onAutoOpened,
  projectId,
  trigger = true,
}: {
  workspaceId: string
  autoOpen?: boolean
  onAutoOpened?: () => void

  projectId?: string
  trigger?: boolean
}) {
  const [open, setOpen] = useAutoOpenDialog(
    'report',
    autoOpen,
    onAutoOpened,
    !projectId,
  )

  return (
    <ReportForm
      workspaceId={workspaceId}
      open={open}
      onOpenChange={setOpen}
      projectId={projectId}
      trigger={
        <CreateTrigger show={trigger}>
          {t('projects.reports.new.action')}
        </CreateTrigger>
      }
    />
  )
}

/** Starts a report from the experiments chosen in a list. */
export function MakeReportButton({
  workspaceId,
  recordIds,
}: {
  workspaceId: string
  recordIds: readonly string[]
}) {
  const [open, setOpen] = useState(false)
  const tooMany = recordIds.length > EXPERIMENT_LIMIT

  return (
    <>
      <Button
        size="sm"
        icon="report"
        disabled={tooMany}
        title={
          tooMany
            ? t('projects.reports.new.tooMany', { n: EXPERIMENT_LIMIT })
            : undefined
        }
        onClick={() => setOpen(true)}
      >
        {t('projects.reports.new.make')}
      </Button>
      {open ? (
        <ReportForm
          workspaceId={workspaceId}
          open
          onOpenChange={setOpen}
          from={recordIds}
        />
      ) : null}
    </>
  )
}

/** The project all the chosen experiments are in, when there is only one. */
function sharedProject(
  records: readonly SubmittedRecord[] = [],
  usable: readonly { id: string }[],
): string {
  const [only, ...others] = new Set(records.map((record) => record.project_id))

  return others.length === 0 && usable.some((project) => project.id === only)
    ? (only ?? '')
    : ''
}

interface ReportFormProps {
  workspaceId: string
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId?: string
  /** The experiments picked before the form was opened. */
  from?: readonly string[]
  trigger?: ReactNode
}

/** What the person has filled in, what is wrong with it, and making it. */
function useReportForm({
  workspaceId,
  open,
  onOpenChange,
  projectId: fixedProjectId,
  from,
}: ReportFormProps) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [pickedProjectId, setPickedProjectId] = useState(fixedProjectId ?? '')
  const [title, setTitle] = useState('')
  const [subtitle, setSubtitle] = useState('')
  const [chosen, setChosen] = useState<string[] | null>(null)
  const [touched, setTouched] = useState(false)
  const projects = useWritableProjects(open)
  const submitted = useSubmittedExperiments(pickedProjectId || null, from)

  const recordIds =
    chosen ?? (from ? (submitted.data ?? []).map((record) => record.id) : [])

  const projectId =
    pickedProjectId ||
    (from ? sharedProject(submitted.data, projects.usable) : '')

  const leftOut =
    from && submitted.data ? from.length - submitted.data.length : 0

  const problems = {
    title:
      title.trim().length < 3
        ? t('projects.reports.new.titleError')
        : undefined,
    project: projectId ? undefined : t('projects.reports.new.projectError'),
    records:
      recordIds.length > EXPERIMENT_LIMIT
        ? t('projects.reports.new.tooMany', { n: EXPERIMENT_LIMIT })
        : undefined,
  }

  const create = useMutation({
    mutationFn: () => {
      const report = { workspaceId, title, subtitle, projectId }

      return recordIds.length > 0
        ? draftReport(notebookDataClient, { ...report, recordIds })
        : createReport(notebookDataClient, report)
    },
    onSuccess: ({ recordId }) => {
      void queryClient.invalidateQueries({ queryKey: reportKeys.all })
      onOpenChange(false)
      toast(t('projects.reports.new.created'))
      void navigate({
        to: '/reports/$reportId',
        params: { reportId: recordId },
      })
    },
    onError: (error: Error) =>
      toast.error(
        isPermissionDenied(error)
          ? t('projects.reports.new.noPermission')
          : error.message || t('projects.reports.new.failed'),
      ),
  })

  return {
    projects,
    submitted,
    leftOut,
    title,
    setTitle,
    subtitle,
    setSubtitle,
    projectId,
    pickProject: (id: string) => {
      setPickedProjectId(id)

      // Another project's experiments are not on offer here.
      if (!from) setChosen(null)
    },
    recordIds,
    setChosen,
    problems: touched ? problems : null,
    pending: create.isPending,
    submit: () => {
      setTouched(true)

      if (Object.values(problems).some(Boolean)) return
      create.mutate()
    },
    clear: () => {
      setTitle('')
      setSubtitle('')
      setPickedProjectId(fixedProjectId ?? '')
      setChosen(null)
      setTouched(false)
    },
  }
}

function ReportForm(props: ReportFormProps) {
  const { open, onOpenChange, projectId: fixedProjectId, from, trigger } = props
  const form = useReportForm(props)
  const { projects, problems, leftOut } = form

  return (
    <CreateDialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next)

        if (!next) form.clear()
      }}
      trigger={trigger}
      title={t('projects.reports.new.title')}
      description={t('projects.reports.new.body')}
      submitLabel={t('projects.reports.new.submit')}
      pendingLabel={t('projects.reports.new.creating')}
      pending={form.pending}
      onSubmit={form.submit}
    >
      {projects.isError ? (
        <Notice
          tone="bad"
          title={t('projects.reports.new.projectsFailed')}
          action={
            <Button size="sm" onClick={projects.refetch}>
              {t('common.actions.tryAgain')}
            </Button>
          }
        >
          {t('projects.reports.new.projectsFailedBody')}
        </Notice>
      ) : null}
      <Field
        label={t('projects.reports.new.titleField')}
        required
        error={problems?.title}
      >
        <Input
          autoFocus
          value={form.title}
          placeholder={t('projects.reports.new.titlePlaceholder')}
          onChange={(e) => form.setTitle(e.target.value)}
        />
      </Field>
      <Field
        label={t('projects.reports.new.project')}
        required
        error={problems?.project}
        hint={
          !projects.isLoading && projects.usable.length === 0
            ? t('projects.reports.new.noProjects')
            : undefined
        }
      >
        <PickerSelect
          noun="project"
          value={form.projectId}
          onChange={form.pickProject}
          disabled={
            Boolean(fixedProjectId) ||
            projects.isLoading ||
            projects.usable.length === 0
          }
          options={projects.usable.map((p) => projectOption(p))}
        />
      </Field>
      {form.projectId || from ? (
        <SubmittedExperimentsField
          label={t('projects.reports.new.from')}
          hint={
            leftOut > 0
              ? t('projects.reports.new.unsubmitted', { n: leftOut })
              : form.submitted.data?.length === 0
                ? t('projects.reports.results.empty')
                : t('projects.reports.new.fromHint')
          }
          submitted={form.submitted}
          values={form.recordIds}
          onChange={form.setChosen}
          error={problems?.records}
        />
      ) : null}
      <Field
        label={t('projects.reports.new.subtitleField')}
        hint={t('projects.reports.new.subtitleHint')}
      >
        <Input
          value={form.subtitle}
          onChange={(e) => form.setSubtitle(e.target.value)}
        />
      </Field>
    </CreateDialog>
  )
}
