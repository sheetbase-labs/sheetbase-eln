import { RecordStateLine } from '#/components/record-page/record-state-line'
import { t } from '#/copy'

/** What keeps this person from editing the report, as the page's state lines. */
export function ReportStateLines({
  locked,
  canEdit,
  canGenerate,
}: {
  locked: boolean
  canEdit: boolean
  canGenerate: boolean
}) {
  return (
    <div className="flex flex-col gap-1">
      {canEdit ? null : (
        <RecordStateLine tone="info">
          <strong className="font-medium">
            {t('projects.reports.builder.readOnlyTitle')}
          </strong>{' '}
          {canGenerate
            ? t('projects.reports.builder.reviewerBody')
            : t('projects.reports.builder.readOnlyBody')}
        </RecordStateLine>
      )}
      {locked ? (
        <RecordStateLine tone="warn">
          <strong className="font-medium">
            {t('projects.reports.builder.lockedTitle')}
          </strong>{' '}
          {t('projects.reports.builder.lockedBody')}
        </RecordStateLine>
      ) : null}
    </div>
  )
}
