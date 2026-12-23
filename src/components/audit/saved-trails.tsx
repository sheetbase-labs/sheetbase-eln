import { useQuery } from '@tanstack/react-query'

import { useUserNames } from '#/lib/user-names'
import { formatDate, notebookDataClient } from '#/lib/notebook-data'
import { listTrailEvidence } from '#/lib/trail-evidence'
import { t } from '#/copy'
import { SectionHeading } from '#/components/ui/section-heading'

function stepKeys(
  steps: { href: string; title: string; identifier?: string }[],
) {
  const seen = new Map<string, number>()

  return steps.map((step) => {
    const base = `${step.href}|${step.identifier ?? step.title}`
    const occurrence = seen.get(base) ?? 0

    seen.set(base, occurrence + 1)

    return `${base}#${occurrence}`
  })
}

export function SavedTrails({ recordId }: { recordId: string }) {
  const trails = useQuery({
    queryKey: ['ui-port', 'trail-evidence', recordId],
    queryFn: () => listTrailEvidence(notebookDataClient, recordId),
  })

  const rows = trails.data ?? []

  const { userLabel } = useUserNames(
    rows.flatMap((row) => (row.saved_by_user_id ? [row.saved_by_user_id] : [])),
  )

  if (rows.length === 0) return null

  return (
    <section
      aria-label={t('projects.savedTrails.title')}
      className="border-b border-border px-6 py-3"
    >
      <SectionHeading count={rows.length} className="mb-1">
        {t('projects.savedTrails.title')}
      </SectionHeading>
      <ul className="m-0 grid list-none gap-2 p-0">
        {rows.map((row) => {
          const keys = stepKeys(row.steps)

          return (
            <li key={row.id} className="text-body">
              <span className="font-medium">
                {row.saved_by_user_id
                  ? userLabel(row.saved_by_user_id)
                  : t('projects.savedTrails.someone')}
              </span>{' '}
              <span className="text-fg-muted">
                {t('projects.savedTrails.saved', {
                  date: formatDate(row.created_at),
                })}
                {row.note ? ` · ${row.note}` : ''}
              </span>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-label text-fg-muted">
                {row.steps.map((step, index) => (
                  <span key={keys[index]}>
                    {index > 0 ? '→ ' : ''}
                    <a className="text-link underline" href={step.href}>
                      {step.identifier ?? step.title}
                    </a>
                  </span>
                ))}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
