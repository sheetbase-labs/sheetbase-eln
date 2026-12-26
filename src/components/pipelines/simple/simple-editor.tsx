import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import { Button } from '#/components/ui/button'
import { Notice } from '#/components/ui/alert'
import { toast } from '#/components/ui/sonner'
import {
  currentVersion,
  draftVersion,
  usePipelineDefinition,
  usePipelineOutputTargets,
  usePipelineVersions,
  useSchedules,
  useWorkspaceMemberNames,
} from '#/components/pipelines/pipelines-data'
import { ConvertDialog } from '#/components/pipelines/convert-dialog'
import { t } from '#/copy'
import { words } from '#/lib/pipelines/simple/words'
import { toJson } from '#/lib/json'
import { notebookDataClient } from '#/lib/notebook-data'
import { simpleConfig, recipeOf } from '#/lib/pipelines/simple/compile'
import { startChanges } from '#/lib/pipelines/simple/start'
import { recipeProblems } from '#/lib/pipelines/simple/recipe'
import type { PipelineRecipe } from '#/lib/pipelines/simple/recipe'
import {
  createPipelineSchedule,
  deletePipelineSchedule,
} from '#/lib/pipelines/data'
import { validatePipelineConfig } from '#/lib/pipelines/config'
import { usePipelineEditor } from '../step-list/use-pipeline-editor'
import { DryRunPanel } from './dry-run-panel'
import { HowItRuns } from './how-it-runs'
import { RecipeEditor } from './recipe-editor'
import { useNotificationChannels } from './use-simple-data'
import { LastRuns } from './last-runs'
import { SectionHeading } from '#/components/ui/section-heading'

const e = words('editor')

async function saveVersion(input: {
  built: unknown
  draft: { id: string; revision: number | string } | undefined
  workspaceId: string
  pipelineId: string
}): Promise<string | undefined> {
  if (!input.built) throw new Error(e('finish'))

  // A choice left open is undefined, which is not JSON: `toJson` leaves it out.
  const configuration = toJson(input.built)

  const saved = input.draft
    ? await notebookDataClient.rpc('update_pipeline_definition_version_draft', {
        p_workspace_id: input.workspaceId,
        p_version_id: input.draft.id,
        p_expected_revision: input.draft.revision,
        p_configuration: configuration,
      })
    : await notebookDataClient.rpc('create_pipeline_definition_version', {
        p_workspace_id: input.workspaceId,
        p_definition_id: input.pipelineId,
        p_configuration: configuration,
      })

  // SAFETY: the version rpcs return the version row, whose id is all that is read.
  return (saved as { id?: string } | null)?.id ?? input.draft?.id
}

function datasetLabelFor(
  datasets: { id: string; displayId: string | null; name: string }[],
  datasetId: string,
): string {
  const dataset = datasets.find((item) => item.id === datasetId)

  if (!dataset) return '—'

  return dataset.displayId
    ? `${dataset.displayId} ${dataset.name}`
    : dataset.name
}

function destinationLabelFor(
  channels: { id: string; description: string | null; key: string }[],
  id: string,
): string {
  const channel = channels.find((item) => item.id === id)

  return channel ? channel.description || channel.key : '—'
}

function datasetNameFor(
  datasets: { id: string; name: string }[],
  id: string,
): string {
  return datasets.find((item) => item.id === id)?.name ?? '—'
}

function ownerNameFor(
  members: Record<string, string> | undefined,
  userId: string | null,
): string | null {
  return userId ? (members?.[userId] ?? null) : null
}

function problemsFor(recipe: PipelineRecipe | null | undefined) {
  return recipe ? recipeProblems(recipe) : []
}

function builtFrom(
  recipe: PipelineRecipe | null | undefined,
  problems: readonly unknown[],
  definition: { description: string | null } | null | undefined,
) {
  return recipe && problems.length === 0
    ? simpleConfig(recipe, definition?.description ?? undefined)
    : null
}

function templateNameFor(
  starting: { fromTemplate: string | null } | undefined,
  source: { version: number } | undefined,
) {
  return starting?.fromTemplate && !source ? starting.fromTemplate : null
}

function versionOrNull(entry: { version: number } | undefined) {
  return entry ? entry.version : null
}

function compiledFrom(built: ReturnType<typeof simpleConfig> | null) {
  return built ? validatePipelineConfig(built) : []
}

function editorIsDirty(
  edited: PipelineRecipe | null,
  source: { version: number } | undefined,
  starting: { recipe: PipelineRecipe } | undefined,
) {
  return edited !== null || (!source && Boolean(starting))
}

function versionNumberFor(
  draft: { version: number } | undefined,
  source: { version: number },
) {
  return draft ? draft.version : source.version + 1
}

function saveErrorMessage(error: Error) {
  return error.message
}

export function SimpleEditor({
  pipelineId,
  workspaceId,
  starting,
}: {
  pipelineId: string
  workspaceId: string

  starting?: { recipe: PipelineRecipe; fromTemplate: string | null }
}) {
  const definition = usePipelineDefinition(pipelineId)
  const versions = usePipelineVersions(pipelineId)
  const list = versions.data ?? []
  const draft = draftVersion(list)
  const published = list.find((v) => v.lifecycle === 'published')
  const source = draft ?? currentVersion(list)
  const stored = recipeOf(source?.configuration)
  const [edited, setEdited] = useState<PipelineRecipe | null>(null)
  const recipe = edited ?? stored ?? starting?.recipe
  const members = useWorkspaceMemberNames()
  const channels = useNotificationChannels()
  const targets = usePipelineOutputTargets()
  const schedules = useSchedules(pipelineId)
  const queryClient = useQueryClient()
  const [convertOpen, setConvertOpen] = useState(false)
  const d = definition.data

  const problems = useMemo(() => problemsFor(recipe), [recipe])

  const built = useMemo(
    () => builtFrom(recipe, problems, d),
    [recipe, problems, d],
  )

  const compiledProblems = useMemo(() => compiledFrom(built), [built])

  const complete = problems.length === 0 && compiledProblems.length === 0
  const dirty = editorIsDirty(edited, source, starting)

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ['ui-port', 'pipelines'] })

  // Saving "When a new snapshot of…" also makes the pipeline start that way.
  const matchStarts = async (saved: PipelineRecipe) => {
    const { add, remove } = startChanges(
      saved,
      stored ?? null,
      schedules.data ?? (await schedules.refetch()).data ?? [],
      Intl.DateTimeFormat().resolvedOptions().timeZone,
    )

    if (add)
      await createPipelineSchedule(notebookDataClient, {
        workspaceId,
        definitionId: pipelineId,
        kind: add.kind,
        spec: add.spec,
      })

    await Promise.all(
      remove.map((start) =>
        deletePipelineSchedule(notebookDataClient, {
          workspaceId,
          scheduleId: start.id,
        }),
      ),
    )
  }

  const persist = async (): Promise<string | undefined> => {
    const id = await saveVersion({ built, draft, workspaceId, pipelineId })

    if (recipe) await matchStarts(recipe)
    setEdited(null)

    return id
  }

  const save = useMutation({
    mutationFn: persist,
    onSuccess: async () => {
      await invalidate()
      toast(e('saved'))
    },
    onError: (error) =>
      toast.error(e('couldNotSave'), {
        description: saveErrorMessage(error),
      }),
  })

  const { setSimple } = usePipelineEditor()
  const persistRef = useRef(persist)

  useEffect(() => {
    persistRef.current = persist
  })

  useEffect(() => {
    setSimple({ dirty, complete, save: () => persistRef.current() })

    return () => setSimple(null)
  }, [dirty, complete, setSimple])

  if (!recipe || !d) return null

  const displayId = d.display_id ?? d.key
  const datasets = targets.data?.datasets ?? []
  const datasetLabel = datasetLabelFor(datasets, recipe.when.datasetId)

  const destinations = (id: string) =>
    destinationLabelFor(channels.data ?? [], id)

  const datasetName = (id: string) => datasetNameFor(datasets, id)

  const owner = ownerNameFor(members.data, d.created_by_user_id)

  return (
    <div className="flex min-w-0 flex-1 overflow-auto max-lg:flex-col">
      <div className="flex min-w-0 flex-1 flex-col gap-4 bg-bg px-6 py-5 max-md:px-4">
        <SimpleEditorHeader
          templateName={templateNameFor(starting, source)}
          dirty={dirty}
          complete={complete}
          saving={save.isPending}
          problems={problems}
          onSave={() => save.mutate()}
        />
        <RecipeEditor
          recipe={recipe}
          onChange={setEdited}
          onConvert={() => setConvertOpen(true)}
          pipelineLabel={displayId}
          ownerName={owner}
        />
        <HowItRuns
          pipelineId={pipelineId}
          workspaceId={workspaceId}
          recipe={recipe}
          datasetLabel={datasetLabel}
          pipelineLink={`/pipelines/${pipelineId}/starts`}
          onChange={setEdited}
          startsOnSave={
            JSON.stringify(stored?.when) !== JSON.stringify(recipe.when)
          }
        />
      </div>
      <SimpleEditorSidebar
        workspaceId={workspaceId}
        pipelineId={pipelineId}
        recipe={recipe}
        complete={complete}
        datasetLabel={datasetLabel}
        people={members.data ?? {}}
        destinations={destinations}
        datasetName={datasetName}
        publishedVersion={versionOrNull(published)}
        draftVersionValue={versionOrNull(draft)}
      />
      {source && stored ? (
        <>
          <ConvertDialog
            open={convertOpen}
            onOpenChange={setConvertOpen}
            workspaceId={workspaceId}
            pipelineId={pipelineId}
            displayId={displayId}
            name={d.name}
            draftVersion={versionNumberFor(draft, source)}
            publishedVersion={published?.version ?? null}
            onDuplicate={() => setConvertOpen(false)}
            onConverted={() => setEdited(null)}
          />
        </>
      ) : null}
    </div>
  )
}

function SimpleEditorHeader({
  templateName,
  dirty,
  complete,
  saving,
  problems,
  onSave,
}: {
  templateName: string | null
  dirty: boolean
  complete: boolean
  saving: boolean
  problems: readonly { message: string }[]
  onSave: () => void
}) {
  return (
    <>
      {templateName ? (
        <Notice tone="info" icon="info">
          {e('template', { template: templateName })}
        </Notice>
      ) : null}
      <div className="flex flex-wrap items-center gap-3 text-label text-fg-muted">
        <SectionHeading level="group">
          {t('data.stepList.heading')}
        </SectionHeading>
        <span className="min-w-0 flex-1 text-right">
          {dirty ? e('unsaved') : ''}
        </span>
        <Button
          variant="secondary"
          size="sm"
          disabled={!complete || !dirty || saving}
          title={complete ? undefined : e('finish')}
          onClick={onSave}
        >
          {saving ? e('saving') : e('save')}
        </Button>
      </div>
      {!complete && problems.length ? (
        <p className="m-0 text-label text-fg-muted">{problems[0].message}</p>
      ) : null}
    </>
  )
}

function SimpleEditorSidebar({
  workspaceId,
  pipelineId,
  recipe,
  complete,
  datasetLabel,
  people,
  destinations,
  datasetName,
  publishedVersion,
  draftVersionValue,
}: {
  workspaceId: string
  pipelineId: string
  recipe: PipelineRecipe
  complete: boolean
  datasetLabel: string
  people: Record<string, string>
  destinations: (id: string) => string
  datasetName: (id: string) => string
  publishedVersion: number | null
  draftVersionValue: number | null
}) {
  return (
    <aside
      aria-label={e('history')}
      className="flex w-[300px] shrink-0 flex-col gap-5 border-l border-border bg-surface p-4 max-lg:w-full max-lg:border-l-0 max-lg:border-t"
    >
      <DryRunPanel
        workspaceId={workspaceId}
        recipe={recipe}
        complete={complete}
        datasetLabel={datasetLabel}
        people={people}
        destinations={destinations}
        datasetName={datasetName}
      />
      <LastRuns
        pipelineId={pipelineId}
        published={publishedVersion}
        draft={draftVersionValue}
      />
    </aside>
  )
}
