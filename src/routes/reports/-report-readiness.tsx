/**
 * The report's readiness inspector: whether it can be generated, what needs
 * attention, who owns it, and the status moves it offers. Split from the route
 * so the screen's own component stays about the page around it.
 */
import { Button } from '#/components/ui/button'
import {
  DescriptionList,
  Inspector,
  InspectorSection,
} from '#/components/ui/layout'
import { Status } from '#/components/ui/status'
import { formatDate } from '#/lib/format-date'
import type { ReportDetail } from '#/lib/reports'
import { t } from '#/copy'

/** How the report's sections stand: ready, stale, or with no source left. */
export interface ReadinessCounts {
  valid: number
  stale: number
  missing: number
}

export function ReportReadinessPanel({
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
    <Inspector
      aria-label={t('projects.reports.builder.readiness')}
      className="w-[320px] gap-0 p-0 max-lg:hidden"
    >
      <div className="flex flex-col gap-4 px-4 py-3.5">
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
              {t('projects.reports.builder.staleCount', {
                n: readiness.stale,
              })}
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
        <InspectorSection title={t('projects.reports.builder.details')}>
          <DescriptionList
            labelWidth={90}
            items={[
              [
                t('projects.reports.builder.owner'),
                userLabel(report.createdByUserId),
              ],
              [
                t('projects.reports.builder.created'),
                formatDate(report.createdAt),
              ],
              [
                t('projects.reports.builder.updated'),
                formatDate(report.updatedAt),
              ],
              [t('projects.reports.builder.version'), report.version],
            ]}
          />
        </InspectorSection>
      </div>
    </Inspector>
  )
}
