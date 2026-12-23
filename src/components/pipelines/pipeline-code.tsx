import { Link } from '@tanstack/react-router'

import { t } from '#/copy'
import { Icon } from '#/components/icons'
import { CodeBlock } from '#/components/ui/code-block'
import { Muted } from '#/components/ui/layout'
import { cn } from '#/lib/utils'
import { Badge } from '#/components/ui/badge'

export function TemporaryArtefact({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  return (
    <Badge
      variant="kind"
      data-slot="temporary-artefact"
      className={cn(
        'gap-1 border-dashed border-border-strong bg-transparent py-0 font-sans text-caption font-normal leading-4 tracking-normal',
        className,
      )}
    >
      <Icon name="clock" size={11} />
      {children}
    </Badge>
  )
}

export interface PipelineStepConfig {
  name: string
  language: string
  statement: string

  plugin?: unknown
}

const pipelineStepsRoute = '/pipelines/$pipelineId/steps' as const

function pipelineStepsLink(pipelineId: string) {
  return { to: pipelineStepsRoute, params: { pipelineId } }
}

export function TemporaryResultNote() {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <TemporaryArtefact>
        {t('data.pipelineCode.temporaryResult')}
      </TemporaryArtefact>
      <Muted className="text-caption">
        {t('data.pipelineCode.tableExistsOnlyWhile')}
      </Muted>
    </div>
  )
}

export function PipelineSteps({
  pipelineId,
  steps,
  transform,
}: {
  pipelineId: string
  steps: PipelineStepConfig[]
  transform?: PipelineStepConfig
}) {
  return (
    <div className="flex flex-col gap-3">
      {(transform ? [transform, ...steps] : steps).map((step, index) => (
        <details
          key={step.name}
          open={index === 0}
          className="border-b border-border pb-3"
          data-slot="pipeline-step"
        >
          <summary className="cursor-pointer text-body font-medium focus-visible:outline-2 focus-visible:outline-focus">
            {index + 1} · {step.name} · {step.language}
          </summary>
          <div className="mt-3 flex flex-col gap-2">
            <CodeBlock
              code={
                step.plugin
                  ? JSON.stringify(step.plugin, null, 2)
                  : step.statement
              }
              label={t('data.pipelineCode.stepStatement', {
                value: index + 1,
                name: step.name,
              })}
            />
            <TemporaryResultNote />
          </div>
        </details>
      ))}
      <Link
        {...pipelineStepsLink(pipelineId)}
        className="text-link self-start text-label"
      >
        {t('data.pipelineCode.editSteps')}
      </Link>
    </div>
  )
}
