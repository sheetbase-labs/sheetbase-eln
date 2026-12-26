import { CommentPanel } from '#/components/comments'
import { NotebookOutlinePanel } from '#/components/notebook/notebook-outline-panel'
import type { NotebookOutlineControls } from '#/components/notebook/notebook-outline-panel'
import { InspectorTabs } from '#/components/record/inspector-tabs'
import { RecordSide } from '#/components/record-page/record-side-panel'
import { EvidencePanel } from '#/components/reports/evidence-panel'
import { reportRecord } from '#/lib/report-blocks'
import { SavedCopies } from '#/components/reports/saved-copies'
import { TitleField } from '#/components/reports/title-field'
import type { ReportEdits } from '#/components/reports/use-report-edits'
import { Property, PropertyList } from '#/components/scientific/property-list'
import { Field } from '#/components/ui/input'
import { ObjectLink } from '#/components/ui/object-link'
import type { NotebookBlock } from '#/lib/notebook-data'
import { formatDate } from '#/lib/format-date'
import { notebookOutline } from '#/lib/notebook-outline'
import type { ReportDetail, ReportGeneration } from '#/lib/reports'
import { t } from '#/copy'

export type ReportSideTab = 'results' | 'properties' | 'outline' | 'comments'

const isTab = (tab: string): tab is ReportSideTab =>
  ['results', 'properties', 'outline', 'comments'].includes(tab)

/** The notebook's side panel, with the results to add while writing. */
export function ReportSide({
  report,
  blocks,
  outline,
  copies,
  edits,
  tab,
  onTabChange,
  user,
}: {
  report: ReportDetail
  blocks: NotebookBlock[]
  outline: NotebookOutlineControls
  copies: readonly ReportGeneration[]
  edits: ReportEdits | null
  tab: ReportSideTab
  onTabChange: (tab: ReportSideTab) => void
  user: { id: string; name: string }
}) {
  const tabs = [
    ...(edits
      ? [
          {
            id: 'results',
            label: t('projects.reports.results.tab'),
            content: (
              <EvidencePanel
                projectId={report.projectId}
                sections={report.sections}
                edits={edits}
              />
            ),
          },
        ]
      : []),
    {
      id: 'properties',
      label: t('notebook.notebookPage.propertiesLabel'),
      content: (
        <ReportProperties report={report} copies={copies} edits={edits} />
      ),
    },
    {
      id: 'outline',
      label: t('notebook.notebookPage.outlineLabel'),
      content: (
        <NotebookOutlinePanel
          entries={notebookOutline(blocks)}
          controls={edits ? outline : undefined}
        />
      ),
    },
    {
      id: 'comments',
      label: t('notebook.notebookPage.commentsLabel'),
      content: (
        <CommentPanel
          recordId={report.recordId}
          workspaceId={report.workspaceId}
          currentUserId={user.id}
          currentUserName={user.name}
          canComment={report.lockedAt === null}
        />
      ),
    },
  ]

  return (
    <InspectorTabs
      tabs={tabs}
      activeTab={tabs.some(({ id }) => id === tab) ? tab : 'properties'}
      onTabChange={(next) => {
        if (isTab(next)) onTabChange(next)
      }}
      hideHeader={false}
    />
  )
}

function ReportProperties({
  report,
  copies,
  edits,
}: {
  report: ReportDetail
  copies: readonly ReportGeneration[]
  edits: ReportEdits | null
}) {
  return (
    <div className="flex flex-col gap-6">
      <RecordSide
        properties={
          <div className="flex flex-col gap-3">
            <PropertyList>
              {report.projectId && report.projectTitle ? (
                <Property label={t('projects.reports.builder.project')}>
                  <ObjectLink kind="project" id={report.projectId} mono={false}>
                    {report.projectTitle}
                  </ObjectLink>
                </Property>
              ) : null}
              <Property label={t('projects.reports.builder.created')}>
                {formatDate(report.createdAt)}
              </Property>
              <Property label={t('projects.reports.builder.updated')}>
                {formatDate(report.updatedAt)}
              </Property>
              <Property label={t('projects.reports.builder.version')}>
                {report.version}
              </Property>
              {!edits && report.subtitle ? (
                <Property label={t('projects.reports.builder.subtitle')} wrap>
                  {report.subtitle}
                </Property>
              ) : null}
            </PropertyList>
            {edits ? (
              <Field label={t('projects.reports.builder.subtitle')}>
                <TitleField
                  label={t('projects.reports.builder.subtitle')}
                  placeholder={t('projects.reports.builder.addSubtitle')}
                  value={report.subtitle ?? ''}
                  onSave={(subtitle) => edits.retitle({ subtitle })}
                />
              </Field>
            ) : null}
          </div>
        }
        extra={<SavedCopies record={reportRecord(report)} copies={copies} />}
        links={{ id: report.recordId }}
        activity={{ recordId: report.recordId }}
      />
    </div>
  )
}
