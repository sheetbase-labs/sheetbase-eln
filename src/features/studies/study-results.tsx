import { RecordResults } from '#/components/record/record-results'
import { EmptyState } from '#/components/ui/empty-state'
import { Section } from '#/components/ui/layout'
import { ObjectLink } from '#/components/ui/object-link'
import { Status } from '#/components/ui/status'
import { t } from '#/copy'
import { useStudyResults } from '#/lib/record-results'
import { statusTone, statusWord } from '#/lib/status-words'

/** What the study's experiments found: a count per experiment, then every result row. */
export function StudyResults({ studyId }: { studyId: string }) {
  const results = useStudyResults(studyId)
  const experiments = results.data?.experiments ?? []

  if (results.data && experiments.length === 0)
    return (
      <div className="px-4 py-5 md:px-6">
        <EmptyState
          icon="chart"
          title={t('studies.results.noExperiments.title')}
          description={t('studies.results.noExperiments.body')}
        />
      </div>
    )

  return (
    <div className="flex flex-col gap-6 px-4 py-5 md:px-6">
      {experiments.length > 0 ? (
        <Section
          title={t('studies.results.byExperiment')}
          count={t('studies.results.summary', {
            count: results.data?.total ?? 0,
            experiments: t('studies.results.experiments', {
              count: experiments.length,
            }),
          })}
        >
          <ul className="m-0 flex max-w-3xl list-none flex-col divide-y divide-border p-0">
            {experiments.map((experiment) => (
              <li
                key={experiment.experimentId}
                className="flex items-center gap-3 py-2 text-body"
              >
                <ObjectLink
                  kind="experiment"
                  id={experiment.experimentId}
                  identifier={experiment.identifier}
                />
                <span className="truncate">{experiment.title}</span>
                <Status
                  tone={statusTone(experiment.status, 'experiment')}
                  className="ml-auto text-fg-muted"
                >
                  {statusWord(experiment.status, 'experiment')}
                </Status>
                <span className="w-24 shrink-0 text-right text-fg-muted num">
                  {experiment.total > 0
                    ? t('studies.results.experimentRow', {
                        count: experiment.total,
                      })
                    : t('studies.results.none')}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      <RecordResults recordId={studyId} scope="study" variant="panel" />
    </div>
  )
}
