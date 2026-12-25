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
import { SectionHeading } from '#/components/ui/section-heading'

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

  return <StepsEditor initiallyDescribing={editor.config.steps.length === 0} />
}

function StepsEditor({
  initiallyDescribing,
}: {
  /** Writing a first pipeline starts with the box; one with steps is read first. */
  initiallyDescribing: boolean
}) {
  const editor = usePipelineEditor()
  const ai = usePageAi()
  const [describing, setDescribing] = useState(initiallyDescribing)
  const view = editor.aiContext

  if (!view) return null

  return (
    <div className="pb-scope flex min-w-0 flex-1 flex-col gap-2 px-4 py-4 sm:px-6">
      <div className="flex flex-wrap items-center gap-3 text-label text-fg-muted">
        <SectionHeading level="group">
          {t('data.stepList.heading')}
        </SectionHeading>
        <span className="min-w-0 flex-1 text-right max-sm:order-last max-sm:basis-full max-sm:text-left">
          {editor.trialAt
            ? t('data.stepList.triedAt', {
                when: formatNotebookDateTime(editor.trialAt.toISOString(), {
                  zone: true,
                }),
              })
            : null}
        </span>
        {ai.live ? (
          <Button
            variant="quiet"
            size="sm"
            icon="spark"
            aria-expanded={describing}
            onClick={() => setDescribing((shown) => !shown)}
          >
            {t('data.pipelineAi.describeChange')}
          </Button>
        ) : null}
        {/* Nothing to save until something has changed. */}
        {editor.dirty ? (
          <Button
            variant="secondary"
            size="sm"
            disabled={!editor.canSave || editor.saveDraft.isPending}
            onClick={() => editor.saveDraft.mutate()}
          >
            {t('data.stepList.saveDraft')}
          </Button>
        ) : null}
      </div>

      {editor.pythonUnavailable ? (
        <Notice tone="bad" title={t('data.pipelineSteps.pythonAvailable')}>
          {editor.pythonUnavailable}
        </Notice>
      ) : null}

      {describing ? (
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
      ) : null}

      <StepList />
    </div>
  )
}
