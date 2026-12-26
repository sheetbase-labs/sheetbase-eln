import { createFileRoute, redirect, useSearch } from '@tanstack/react-router'

import { useState } from 'react'

import { t } from '#/copy'
import { usePageAi } from '#/lib/use-page-ai'
import { Button } from '#/components/ui/button'
import { Notice } from '#/components/ui/alert'
import { AiPipelineBox } from '#/components/pipelines/ai-pipeline-box'
import { VersionFileEditor } from '#/components/pipelines/advanced/version-file-editor'
import { StepList } from '#/components/pipelines/step-list/step-list'
import { usePipelineEditor } from '#/components/pipelines/step-list/use-pipeline-editor'
import { formatNotebookDateTime } from '#/lib/notebook-data'
import { signInRedirect } from '#/lib/sign-in-redirect'
import {
  draftVersion,
  usePipelineVersions,
} from '#/components/pipelines/pipelines-data'
import { SimpleEditor } from '#/components/pipelines/simple/simple-editor'
import { recipeOf } from '#/lib/pipelines/simple/compile'
import { templateById } from '#/lib/pipelines/templates'

export const Route = createFileRoute('/pipelines/$pipelineId/steps')({
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) {
      throw redirect(signInRedirect(location))
    }

    return { context }
  },
  component: PipelineSteps,
})

function PipelineSteps() {
  const { pipelineId } = Route.useParams()
  const { context } = Route.useRouteContext()
  const versions = usePipelineVersions(pipelineId)
  const list = versions.data ?? []

  const source =
    draftVersion(list) ??
    list.find((v) => v.lifecycle === 'published') ??
    list.at(0)

  // SAFETY: `template` is the only search key this page reads; any other value is ignored.
  const search = useSearch({ strict: false }) as { template?: string }
  const template = search.template ? templateById(search.template) : undefined

  if (recipeOf(source?.configuration) || (!source && template))
    return (
      <SimpleEditor
        pipelineId={pipelineId}
        workspaceId={context.workspace?.id ?? ''}
        starting={
          template
            ? { recipe: template.recipe, fromTemplate: template.title }
            : undefined
        }
      />
    )

  return <StandardSteps />
}

function StandardSteps() {
  const editor = usePipelineEditor()

  if (!editor.config) return null

  if (editor.advanced)
    return (
      <div className="pb-scope flex min-w-0 flex-1 flex-col">
        {editor.pythonUnavailable ? (
          <Notice tone="bad" title={t('data.pipelineSteps.pythonAvailable')}>
            {editor.pythonUnavailable}
          </Notice>
        ) : null}
        <VersionFileEditor />
      </div>
    )

  return <StepsEditor empty={editor.config.steps.length === 0} />
}

function draftState(editor: ReturnType<typeof usePipelineEditor>) {
  const { current, draft, dirty } = editor

  // Only while a change waits to be published: the header names the version.
  const runs =
    current?.lifecycle === 'published' && (draft || dirty)
      ? t('data.stepList.runsKeepUsing', { version: current.version })
      : null

  return [editState(editor), runs].filter(Boolean).join(' · ')
}

function editState(editor: ReturnType<typeof usePipelineEditor>) {
  if (editor.dirty)
    return editor.errors.length
      ? t('data.stepList.unsavedProblem', { problem: editor.errors[0].message })
      : t('data.stepList.unsaved')

  return editor.trialAt
    ? t('data.stepList.triedAt', {
        when: formatNotebookDateTime(editor.trialAt.toISOString(), {
          zone: true,
        }),
      })
    : null
}

function DraftBar({
  describing,
  onDescribe,
}: {
  describing: boolean
  /** Left out where no AI is set up. */
  onDescribe: (() => void) | undefined
}) {
  const editor = usePipelineEditor()

  return (
    <div className="flex min-h-10 flex-wrap items-center gap-2 border-b border-border px-4 py-1.5 text-label text-fg-muted sm:px-6">
      <span className="min-w-0 flex-1">{draftState(editor)}</span>
      {onDescribe ? (
        <Button
          variant="quiet"
          size="sm"
          icon="spark"
          aria-expanded={describing}
          onClick={onDescribe}
        >
          {t('data.pipelineAi.describeChange')}
        </Button>
      ) : null}
      {/* Nothing to save until something has changed. */}
      {editor.dirty ? (
        <>
          <Button variant="quiet" size="sm" onClick={editor.discard}>
            {t('data.stepList.discard')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={!editor.canSave || editor.saveDraft.isPending}
            onClick={() => editor.saveDraft.mutate()}
          >
            {t('data.stepList.saveDraft')}
          </Button>
        </>
      ) : null}
    </div>
  )
}

function StepsEditor({ empty }: { empty: boolean }) {
  const editor = usePipelineEditor()
  const ai = usePageAi()
  // Until someone opens, closes or writes in the box, it shows only while there are no steps.
  const [chosen, setChosen] = useState<boolean>()
  const describing = chosen ?? empty
  const view = editor.aiContext

  if (!view) return null

  return (
    <div className="pb-scope flex min-h-0 min-w-0 flex-1 flex-col">
      {editor.trialAt || ai.live || editor.dirty ? (
        <DraftBar
          describing={describing}
          onDescribe={ai.live ? () => setChosen(!describing) : undefined}
        />
      ) : null}

      {editor.pythonUnavailable ? (
        <Notice tone="bad" title={t('data.pipelineSteps.pythonAvailable')}>
          {editor.pythonUnavailable}
        </Notice>
      ) : null}

      {describing && ai.live ? (
        <div
          className="border-b border-border px-4 py-3 sm:px-6"
          onFocus={() => setChosen(true)}
        >
          <AiPipelineBox
            current={{
              description: view.description,
              inputs: view.inputs,
              parameters: view.parameters,
              statement: view.transform.statement,
              language: view.transform.language,
              steps: view.steps ?? [],
            }}
            onApply={editor.applyAiDraft}
          />
        </div>
      ) : null}

      <StepList />
    </div>
  )
}
