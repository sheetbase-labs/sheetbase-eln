import { Button } from '#/components/ui/button'
import { InspectorSection } from '#/components/ui/layout'
import {
  RecordProperties,
  RecordSide,
} from '#/components/record-page/record-side-panel'
import { Status } from '#/components/ui/status'
import { formatDate } from '#/lib/format-date'
import type { ReportDetail } from '#/lib/reports'
import { t } from '#/copy'

export interface ReadinessCounts {
  valid: number
  stale: number
  missing: number
}

export function ReportSide({
  report,
  readiness,
  ready,
  userLabel,
  checking,
  onCheck,
}: {
  report: ReportDetail
  readiness: ReadinessCounts
  ready: boolean
  userLabel: (id: string) => string
  checking: boolean
  onCheck: () => void
}) {
  const attention = readiness.stale + readiness.missing

  return (
    <RecordSide
      properties={
        <RecordProperties
          items={[
            {
              label: t('projects.reports.builder.owner'),
              value: userLabel(report.createdByUserId),
            },
            {
              label: t('projects.reports.builder.created'),
              value: formatDate(report.createdAt),
            },
            {
              label: t('projects.reports.builder.updated'),
              value: formatDate(report.updatedAt),
            },
            {
              label: t('projects.reports.builder.version'),
              value: String(report.version),
            },
          ]}
        />
      }
      extra={
        <InspectorSection title={t('projects.reports.builder.readiness')}>
          <Status tone={ready ? 'ok' : 'warn'}>
            {ready
              ? t('projects.reports.builder.readyTitle')
              : t('projects.reports.builder.notReadyTitle')}
          </Status>
          <p className="text-label text-fg-muted">
            {t('projects.reports.builder.readyCount', {
              valid: report.sections.length - attention,
              sections: report.sections.length,
            })}
          </p>
          {readiness.stale > 0 ? (
            <p className="text-label">
              {t('projects.reports.builder.staleCount', { n: readiness.stale })}
            </p>
          ) : null}
          {readiness.missing > 0 ? (
            <p className="text-label">
              {t('projects.reports.builder.missingCount', {
                n: readiness.missing,
              })}
            </p>
          ) : null}
          <Button
            disabled={checking || report.sections.length === 0}
            onClick={onCheck}
          >
            {checking
              ? t('projects.reports.builder.checking')
              : t('projects.reports.builder.check')}
          </Button>
        </InspectorSection>
      }
      links={{ id: report.recordId }}
      activity={{ recordId: report.recordId }}
    />
  )
}
