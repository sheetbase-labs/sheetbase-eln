import { t } from '#/copy'
import { PickerSelect } from '#/components/record-picker/entity-picker'
import { useState } from 'react'
import { z } from 'zod'
import {
  createFileRoute,
  Link,
  redirect,
  useNavigate,
} from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { PageHeader } from '#/components/ui/layout'
import { Notice } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Field, Input } from '#/components/ui/input'
import { Select } from '#/components/ui/select'
import { ObjectLink } from '#/components/ui/object-link'
import { toast } from '#/components/ui/sonner'
import { createAdHocSheetInstance } from '#/lib/sheet-instance-data'
import type { SheetInstanceState } from '#/lib/sheet-instance'
import { soleProjectId } from '#/lib/sole-project'
import { fetchProjectSummaries } from '#/components/projects/project-data'
import { notebookDataClient } from '#/lib/notebook-data'
import { insertSheetInstanceBlock } from '#/lib/notebook-mutations'
import {
  fetchDatasetSheetOptions,
  openDatasetInNewSheet,
  openDatasetInSheet,
} from '#/lib/sheet-from-dataset'
import type { DatasetSheetOption } from '#/lib/sheet-from-dataset'
import type { UseQueryResult } from '@tanstack/react-query'
import { cancelTarget, parseCreateContext } from '#/lib/create-context-search'
import type { CreateContextSearch } from '#/lib/create-context-search'
import { signInRedirect } from '#/lib/sign-in-redirect'
import { Choice } from '#/components/ui/choice'
import { RadioGroup } from '#/components/ui/radio-group'
import { datasetOption } from '#/components/record-picker/entity-options'
import { useDatasetOptions } from '#/components/record-picker/use-dataset-options'

export const Route = createFileRoute('/sheets/new')({
  validateSearch: (search): CreateContextSearch => parseCreateContext(search),
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) {
      throw redirect(signInRedirect(location))
    }

    return { context }
  },
  component: NewSheet,
})

function blankState(): SheetInstanceState {
  return {
    bindings: [],
    localFields: [],
    localValues: {},
    calculationOverrides: {},
    presentation: {
      columnOrder: [],
      hiddenColumnIds: [],
      columnWidths: {},
      frozenColumnCount: 0,
      density: 'standard',
      filters: [],
      sorts: [],
    },
    provenance: { createdFrom: 'ad_hoc' },
  }
}

type NewSheetExperiment = {
  id: string
  identifier: string
  title: string
  project_id: string | null
  locked_at: string | null
}

type NewSheetDataset = {
  id: string
  name: string
  display_id: string | null
  primary_project_id: string | null
}

const SHEET_STARTS = ['blank', 'paste', 'dataset'] as const

type SheetStart = (typeof SHEET_STARTS)[number]

const sheetStartSchema = z.enum(SHEET_STARTS)

/** What the sheet is made from: the notebook it goes into and its dataset. */
function useSheetSources(search: CreateContextSearch, datasetId: string) {
  const experiment = useQuery({
    queryKey: ['ui-port', 'sheets', 'new', 'experiment', search.experiment],
    enabled: Boolean(search.experiment),
    queryFn: () =>
      notebookDataClient
        .list<NewSheetExperiment>(
          'records',
          `?id=eq.${encodeURIComponent(search.experiment ?? '')}&select=id,identifier,title,project_id,locked_at&limit=1`,
        )
        .then((rows) => rows[0] ?? null),
  })

  const dataset = useQuery({
    queryKey: ['ui-port', 'sheets', 'new', 'dataset', datasetId],
    enabled: Boolean(datasetId),
    queryFn: () =>
      notebookDataClient
        .list<NewSheetDataset>(
          'datasets',
          `?id=eq.${encodeURIComponent(datasetId)}&select=id,name,display_id,primary_project_id&limit=1`,
        )
        .then((rows) => rows[0] ?? null),
  })

  const options = useQuery({
    queryKey: ['ui-port', 'sheets', 'new', 'dataset-sheet-options', datasetId],
    enabled: Boolean(datasetId),
    queryFn: () => fetchDatasetSheetOptions(notebookDataClient, datasetId),
  })

  /** Everything the chosen start needs has been read, and allows a sheet. */
  const ready =
    !experiment.isLoading &&
    !experiment.data?.locked_at &&
    !dataset.isLoading &&
    (!datasetId || options.isSuccess)

  return { experiment, dataset, options, ready }
}

/** Makes the sheet, puts it in its notebook and opens it. */
function useCreateSheet({
  input,
  experiment,
  datasetLabel,
  paste,
}: {
  input: Omit<CreateSheetInput, 'notebookRecordId'>
  experiment: NewSheetExperiment | null | undefined
  datasetLabel: string | null
  paste: boolean
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const land = (sheetId: string) =>
    navigate({
      to: '/sheets/$sheetId',
      params: { sheetId },
      search: {
        projectId: input.projectId,
        paste: paste ? true : undefined,
      },
    })

  return useMutation({
    mutationFn: () =>
      createSheet({ ...input, notebookRecordId: experiment?.id ?? null }),
    onSuccess: async ({ instance, inNotebook: placed }) => {
      const inNotebook =
        placed ?? (await attachToNotebook(experiment, instance.id))

      await queryClient.invalidateQueries({
        queryKey: ['ui-port', 'project-sheets'],
      })
      toast(t('notebook.sheetsNew.sheetCreated'), {
        description: createdDescription({
          experiment,
          datasetLabel,
          datasetId: input.datasetId,
          inNotebook,
        }),
      })
      await land(instance.id)
    },
    onError: (error) =>
      toast.error(t('notebook.sheetsNew.couldNotCreateThe'), {
        description:
          error instanceof Error
            ? error.message
            : t('notebook.sheetsNew.theDatabaseRefusedItDescription'),
      }),
  })
}

function NewSheet() {
  const { context } = Route.useRouteContext()
  const search = Route.useSearch()

  const { data: projects = [] } = useQuery({
    queryKey: ['ui-port', 'sheets', 'new', 'projects'],
    queryFn: () => fetchProjectSummaries(undefined),
  })

  const [start, setStart] = useState<SheetStart>(
    search.dataset ? 'dataset' : 'blank',
  )

  const [chosenDataset, setChosenDataset] = useState(search.dataset)

  const fromDataset = start === 'dataset'
  const datasetId = fromDataset ? (chosenDataset ?? '') : ''

  const { experiment, dataset, options, ready } = useSheetSources(
    search,
    datasetId,
  )

  const [chosenProject, setChosenProject] = useState<string | null>(null)

  const projectId =
    chosenProject ||
    impliedProjectOf(search, experiment.data, dataset.data, projects)

  const [typedName, setName] = useState<string | null>(null)

  // The dataset read is off, so holds nothing, until a dataset is picked.
  const name =
    typedName ?? dataset.data?.name ?? t('notebook.sheetsNew.untitledSheet')

  const [optionId, setOptionId] = useState('')

  const option = chosenDatasetOption(options.data, optionId)

  const create = useCreateSheet({
    input: {
      workspaceId: context.workspace?.id ?? '',
      name,
      datasetId,
      option,
      projectId,
    },
    experiment: experiment.data,
    datasetLabel: datasetLabelOf(dataset.data),
    paste: start === 'paste',
  })

  const cancelTo = hasCreateContext(search)
    ? cancelTarget(search, '/sheets/new')
    : undefined

  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-auto">
      <PageHeader title={t('notebook.sheetsNew.newSheetTitle')} />
      <div className="flex w-[560px] max-w-full flex-col gap-4 px-4 py-5 md:px-6">
        <NewSheetNotices experiment={experiment.data} />
        <SheetStartField start={start} onStart={setStart} />
        {fromDataset ? (
          <SheetDatasetFields
            datasetId={datasetId}
            dataset={dataset.data}
            onDataset={setChosenDataset}
            options={options}
            chosen={option}
            onChoose={setOptionId}
          />
        ) : null}
        <SheetProjectField
          projects={projects}
          projectId={projectId}
          onProject={setChosenProject}
        />
        <Field label={t('notebook.sheetsNew.nameLabel')}>
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <CreateSheetActions
          disabled={
            !ready ||
            !projectId ||
            create.isPending ||
            (fromDataset && !datasetId)
          }
          label={ACTION_LABEL[start]}
          onCreate={() => create.mutate()}
          cancelTo={cancelTo}
          error={create.error}
        />
      </div>
    </div>
  )
}

function SheetProjectField({
  projects,
  projectId,
  onProject,
}: {
  projects: Awaited<ReturnType<typeof fetchProjectSummaries>>
  projectId: string
  onProject: (projectId: string) => void
}) {
  return (
    <Field label={t('notebook.sheetsNew.projectLabel')} required>
      <PickerSelect
        noun="project"
        value={projectId}
        onChange={onProject}
        options={projects.map((p) => ({
          id: p.id,
          identifier: p.displayId ?? undefined,
          label: p.title,
        }))}
      />
    </Field>
  )
}

const ACTION_LABEL: Record<SheetStart, string> = {
  blank: t('notebook.sheetsNew.createBlankSheet'),
  paste: t('notebook.sheetsNew.createSheetAndPaste'),
  dataset: t('notebook.sheetsNew.openDatasetInA'),
}

/** The notebook the sheet goes into, and why a signed one can't take it. */
function NewSheetNotices({
  experiment,
}: {
  experiment: NewSheetExperiment | null | undefined
}) {
  if (!experiment) return null

  if (experiment.locked_at)
    return (
      <Notice
        tone="warn"
        title={t('notebook.sheetsNew.identifierIsSignedTitle', {
          identifier: experiment.identifier,
        })}
      >
        {t('notebook.sheetsNew.aSignedNotebookTakes')}
      </Notice>
    )

  return (
    <p className="m-0 text-body text-fg-muted">
      {t('notebook.sheetsNew.goesIntoNotebook')}{' '}
      <ObjectLink
        kind="experiment"
        id={experiment.id}
        identifier={experiment.identifier}
      />{' '}
      {experiment.title}
    </p>
  )
}

function SheetStartField({
  start,
  onStart,
}: {
  start: SheetStart
  onStart: (start: SheetStart) => void
}) {
  return (
    <RadioGroup
      aria-label={t('notebook.sheetsNew.startWith')}
      value={start}
      onValueChange={(value) => onStart(sheetStartSchema.parse(value))}
    >
      <Choice value="blank" title={t('notebook.sheetsNew.blankSheetTitle')}>
        {t('notebook.sheetsNew.blankBody')}
      </Choice>
      <Choice value="paste" title={t('notebook.sheetsNew.pasteATableTitle')}>
        {t('notebook.sheetsNew.pasteBody')}
      </Choice>
      <Choice value="dataset" title={t('notebook.sheetsNew.title')}>
        {t('notebook.sheetsNew.datasetBody')}
      </Choice>
    </RadioGroup>
  )
}

function SheetDatasetFields({
  datasetId,
  dataset,
  onDataset,
  options,
  chosen,
  onChoose,
}: {
  datasetId: string
  dataset: NewSheetDataset | null | undefined
  onDataset: (datasetId: string) => void
  options: UseQueryResult<DatasetSheetOption[]>
  chosen: DatasetSheetOption | undefined
  onChoose: (versionId: string) => void
}) {
  const datasets = useDatasetOptions(true, notebookDataClient)

  return (
    <>
      <Field label={t('notebook.sheetsNew.datasetLabel')} required>
        <PickerSelect
          noun="dataset"
          value={datasetId}
          onChange={onDataset}
          selected={
            dataset
              ? datasetOption({ id: dataset.id, name: dataset.name })
              : undefined
          }
          options={(datasets.data ?? []).map((d) => ({
            id: d.id,
            label: d.label,
          }))}
        />
      </Field>
      <SheetLayoutField
        datasetId={datasetId}
        options={options}
        chosen={chosen}
        onChoose={onChoose}
      />
    </>
  )
}

function SheetLayoutField({
  datasetId,
  options,
  chosen,
  onChoose,
}: {
  datasetId: string
  options: UseQueryResult<DatasetSheetOption[]>
  chosen: DatasetSheetOption | undefined
  onChoose: (versionId: string) => void
}) {
  if (!datasetId) return null

  if (options.isError)
    return (
      <Notice
        tone="bad"
        title={t('notebook.sheetsNew.sheetCompatibilityCouldNotTitle')}
        action={
          <Button onClick={() => void options.refetch()}>
            {t('common.actions.tryAgain')}
          </Button>
        }
      >
        {t('notebook.sheetsNew.checkYourWorkspaceAccess')}
      </Notice>
    )

  // With no saved layout that fits, the sheet shows every column.
  if (options.isSuccess && !chosen) return null

  return (
    <Field
      label={t('notebook.sheetsNew.label')}
      hint={t('notebook.sheetsNew.hint')}
    >
      <Select
        value={chosen?.versionId ?? ''}
        onChange={(e) => onChoose(e.target.value)}
        disabled={options.isPending}
      >
        {(options.data ?? []).map((o) => (
          <option
            key={o.versionId}
            value={o.versionId}
            disabled={Boolean(o.unavailableReason) || !o.datasetParameterId}
          >
            {o.definitionName} v{o.version}
            {o.unavailableReason ? ` — ${o.unavailableReason}` : ''}
          </option>
        ))}
      </Select>
    </Field>
  )
}

type CreateSheetInput = {
  workspaceId: string
  name: string
  /** Empty for a sheet that starts blank or from a paste. */
  datasetId: string
  option: DatasetSheetOption | undefined
  projectId: string
  notebookRecordId: string | null
}

type CreatedSheet = {
  instance: { id: string }
  inNotebook: boolean | null
}

async function createSheet(input: CreateSheetInput): Promise<CreatedSheet> {
  const sheetName = input.name.trim() || t('notebook.sheetsNew.untitledSheet')

  if (input.datasetId && !input.option) {
    const opened = await openDatasetInNewSheet(notebookDataClient, {
      datasetId: input.datasetId,
      name: sheetName,
      projectId: input.projectId || null,
      notebookRecordId: input.notebookRecordId,
    })

    return {
      instance: opened.instance,
      inNotebook: input.notebookRecordId ? Boolean(opened.blockId) : null,
    }
  }

  if (input.datasetId && input.option) {
    return {
      instance: await openDatasetInSheet(notebookDataClient, {
        workspaceId: input.workspaceId,
        name: sheetName,
        option: input.option,
        datasetId: input.datasetId,
        projectId: input.projectId || null,
        notebookRecordId: input.notebookRecordId,
      }),
      inNotebook: null,
    }
  }

  return {
    instance: await createAdHocSheetInstance({
      workspaceId: input.workspaceId,
      name: sheetName,
      projectId: input.projectId,
      notebookRecordId: input.notebookRecordId,
      state: blankState(),
    }),
    inNotebook: null,
  }
}

async function attachToNotebook(
  experiment: NewSheetExperiment | null | undefined,
  instanceId: string,
): Promise<boolean> {
  if (!experiment) return false

  try {
    await insertSheetInstanceBlock(notebookDataClient, {
      recordId: experiment.id,
      instanceId,
    })

    return true
  } catch {
    return false
  }
}

function createdDescription({
  experiment,
  datasetLabel,
  datasetId,
  inNotebook,
}: {
  experiment: NewSheetExperiment | null | undefined
  datasetLabel: string | null
  datasetId: string
  inNotebook: boolean
}): string {
  if (experiment)
    return inNotebook
      ? t('notebook.sheetsNew.description', {
          identifier: experiment.identifier,
        })
      : t('notebook.sheetsNew.itBelongsToIdentifierDescription', {
          identifier: experiment.identifier,
        })

  if (datasetLabel && datasetId)
    return t('notebook.sheetsNew.datasetlabelIsOpenInDescription', {
      datasetLabel,
    })

  return t('notebook.sheetsNew.bringInDataYouDescription')
}

function chosenDatasetOption(
  options: readonly DatasetSheetOption[] | undefined,
  optionId: string,
): DatasetSheetOption | undefined {
  const usable = (option: DatasetSheetOption) =>
    Boolean(option.datasetParameterId) && !option.unavailableReason

  const chosen = (options ?? []).find(
    (option) => option.versionId === optionId && usable(option),
  )

  return chosen ?? (options ?? []).find(usable)
}

function datasetLabelOf(
  dataset: NewSheetDataset | null | undefined,
): string | null {
  if (!dataset) return null

  return dataset.display_id ?? dataset.name
}

function impliedProjectOf(
  search: CreateContextSearch,
  experiment: NewSheetExperiment | null | undefined,
  dataset: NewSheetDataset | null | undefined,
  projects: readonly { id: string }[],
): string {
  return (
    search.project ??
    experiment?.project_id ??
    dataset?.primary_project_id ??
    soleProjectId(projects.map((p) => p.id)) ??
    ''
  )
}

function hasCreateContext(search: CreateContextSearch): boolean {
  return Boolean(search.project || search.experiment || search.dataset)
}

function CreateSheetActions({
  disabled,
  label,
  onCreate,
  cancelTo,
  error,
}: {
  disabled: boolean
  label: string
  onCreate: () => void
  cancelTo: string | undefined
  error: Error | null
}) {
  return (
    <>
      <div className="flex gap-2">
        <Button variant="primary" disabled={disabled} onClick={onCreate}>
          {label}
        </Button>
        {cancelTo ? (
          <Button nativeButton={false} render={<Link to={cancelTo} />}>
            {t('common.actions.cancel')}
          </Button>
        ) : null}
      </div>
      {error ? (
        <Notice tone="bad" title={t('notebook.sheetsNew.sheetCouldNotBeTitle')}>
          {error.message}
        </Notice>
      ) : null}
    </>
  )
}
