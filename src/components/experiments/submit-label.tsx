import { usePhoneChecklist } from '#/components/notebook/phone-checklist-place'
import { t } from '#/copy'
import { isReturnedStatus } from '#/lib/workflow-words'

export function SubmitLabel({ status }: { status: string }) {
  const checklist = usePhoneChecklist()

  if (isReturnedStatus('experiment', status))
    return <>{t('projects.lifecycle.resubmit')}</>

  // Under the steps the button has the whole row.
  if (checklist?.open) return <>{t('projects.lifecycle.submitForReview')}</>

  return (
    <>
      <span className="max-md:hidden">
        {t('projects.lifecycle.submitForReview')}
      </span>
      <span className="md:hidden">{t('common.actions.submit')}</span>
    </>
  )
}
