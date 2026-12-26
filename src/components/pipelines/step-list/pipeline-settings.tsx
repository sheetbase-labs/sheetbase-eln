import { t } from '#/copy'
import { ParametersEditor } from '#/components/pipelines/parameters-editor'
import { PythonPackagesEditor } from '#/components/pipelines/python-editor'
import { Field } from '#/components/ui/input'
import { SectionHeading } from '#/components/ui/section-heading'
import { BoardTextarea } from '#/features/pipelines/board/board'
import type { PipelineConfig } from '#/lib/pipelines/config'
import type { PipelineEditor } from './use-pipeline-editor'

/** What holds for the whole pipeline and not for one step. */
export function PipelineSettings({
  editor,
  config,
}: {
  editor: PipelineEditor
  config: PipelineConfig
}) {
  const { setConfig } = editor

  const problems = editor.errors.filter(
    (error) =>
      error.field.startsWith('parameters') || error.field === 'description',
  )

  return (
    <div className="flex max-w-[760px] flex-col gap-4">
      <Field label={t('data.pipelineSteps.description')}>
        <BoardTextarea
          aria-label={t('data.pipelineSteps.description')}
          rows={1}
          placeholder={t('data.pipelineSteps.whatPipeline')}
          value={config.description ?? ''}
          onChange={(e) =>
            setConfig((c) => {
              const { description: _d, ...rest } = c

              return e.target.value
                ? { ...rest, description: e.target.value }
                : rest
            })
          }
        />
      </Field>
      <section className="flex flex-col gap-2">
        <SectionHeading level="small">
          {t('data.stepList.askedAtRun')}
        </SectionHeading>
        <ParametersEditor
          parameters={config.parameters}
          onChange={(parameters) => setConfig((c) => ({ ...c, parameters }))}
        />
      </section>
      {editor.usesPython ? (
        <section className="flex flex-col gap-2">
          <SectionHeading level="small">
            {t('data.pipelineSteps.pythonPackages', {
              length: config.pythonRequirements?.length ?? 0,
            })}
          </SectionHeading>
          <PythonPackagesEditor
            requirements={config.pythonRequirements ?? []}
            runtime={editor.runtime.data}
            onChange={(pythonRequirements) =>
              setConfig((c) => ({ ...c, pythonRequirements }))
            }
          />
        </section>
      ) : null}
      {problems.length ? (
        <ul className="m-0 flex list-none flex-col gap-0.5 p-0 text-label text-danger-text">
          {problems.map((error) => (
            <li key={`${error.field}:${error.message}`}>{error.message}</li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
