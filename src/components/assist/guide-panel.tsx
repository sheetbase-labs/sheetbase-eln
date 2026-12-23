import { t } from '#/copy'
import type {
  GuideAcceptKey,
  GuideStepState,
  GuidedWorkflow,
} from '#/lib/assist-guide'
import { Button, buttonVariants } from '#/components/ui/button'

import { ExplainPanel } from './explain-panel'
import { Card } from '#/components/ui/card'
import { SectionHeading } from '#/components/ui/section-heading'
import { Notice } from '#/components/ui/alert'

const STATE_LABEL = {
  done: 'Done',
  current: 'Current',
  blocked: 'Blocked',
} satisfies Record<GuideStepState, string>

export function GuidePanel({
  workflow,
  accepting,
  onAccept,
}: {
  workflow: GuidedWorkflow
  accepting?: boolean
  onAccept: (key: GuideAcceptKey) => void
}) {
  return (
    <Card
      render={<section />}
      tone="plain"
      padding="sm"
      aria-label={t('notebook.guidePanel.ariaLabel', { title: workflow.title })}
      className="space-y-2 bg-surface-muted/20 text-caption"
    >
      <Notice icon={false} className="text-fg-muted">
        {workflow.marking.badge}
      </Notice>
      <SectionHeading as="h4" level="small">
        {workflow.title}
      </SectionHeading>
      <p>{workflow.description}</p>
      {workflow.complete ? (
        <p className="font-medium">
          {t('notebook.guidePanel.workflowCompleteEveryStep')}
        </p>
      ) : null}
      <ol className="space-y-2">
        {workflow.steps.map((step, index) => (
          <li
            key={step.id}
            aria-label={t('notebook.guidePanel.stepLabel', {
              number: index + 1,
              title: step.title,
              state: STATE_LABEL[step.state],
            })}
            className="space-y-1 border-t border-border-subtle pt-2"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="font-medium">
                {index + 1}. {step.title}
              </p>
              <span className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-caption">
                {STATE_LABEL[step.state]}
              </span>
            </div>
            <p className="text-fg-muted">{step.detail}</p>
            {step.objects.map((object) => (
              <p key={`${object.kind}:${object.id}`} className="text-fg-muted">
                <span className="font-mono">
                  [{object.kind} {object.id}]
                </span>{' '}
                <span className="font-mono">{object.deepLink}</span>
              </p>
            ))}
            {step.blockedReason ? <p>{step.blockedReason}</p> : null}
            {step.explanation ? (
              <ExplainPanel explanation={step.explanation} />
            ) : null}
            {step.nextActions.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {step.nextActions.map((action) => {
                  if (action.target.kind === 'navigate') {
                    return (
                      <a
                        key={action.label}
                        href={action.target.href}
                        aria-label={action.label}
                        title={action.target.hint}
                        className={buttonVariants({
                          variant: 'secondary',
                          size: 'sm',
                        })}
                      >
                        {action.label}
                      </a>
                    )
                  }

                  const acceptKey = action.target.acceptKey

                  return (
                    <Button
                      key={action.label}
                      size="sm"
                      variant="secondary"
                      title={action.target.hint}
                      disabled={accepting}
                      onClick={() => onAccept(acceptKey)}
                    >
                      {action.label}
                    </Button>
                  )
                })}
              </div>
            ) : null}
          </li>
        ))}
      </ol>
      <p className="text-fg-muted">{workflow.marking.note}</p>
    </Card>
  )
}
