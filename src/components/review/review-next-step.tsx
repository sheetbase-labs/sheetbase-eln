import { Notice } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import type { ReviewNextStep } from '#/lib/review-next-step'
import { t } from '#/copy'

export function ReviewNextStepPanel({
  step,
  action,
}: {
  step: ReviewNextStep

  action?: { label: string; onClick: () => void }
}) {
  return (
    <Notice
      role="region"
      aria-label={t('projects.nextStep.label')}
      icon="info"
      title={step.headline}
      action={
        action ? (
          <Button size="sm" onClick={action.onClick}>
            {action.label}
          </Button>
        ) : null
      }
    >
      {step.detail}
    </Notice>
  )
}
