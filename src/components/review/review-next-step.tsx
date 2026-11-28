import { Notice } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import type { ReviewNextStep } from '#/lib/review-next-step'
import { t } from '#/copy'

/**
 * What happens next on this review, worded by `reviewNextStep`. The next review
 * waiting on the reader opens by itself after a decision (`useOpenNextReview`),
 * so this panel no longer carries a link to it.
 */
export function ReviewNextStepPanel({
  step,
  action,
}: {
  step: ReviewNextStep
  /** The one thing the reader can do about it right now, e.g. Sign now. */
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
